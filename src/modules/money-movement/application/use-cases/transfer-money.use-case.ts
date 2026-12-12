import { Money } from '../../../../common/domain/value-objects/money.value-object';
import { ValidationError } from '../../../../common/domain/errors/common.errors';
import {
  UnitOfWorkPort,
  MoneyMovementTransactionContext,
  TransferExecutionResult
} from '../ports/unit-of-work.port';
import {
  AccountNotFoundError,
  AccountClosedError,
  InsufficientFundsError,
  SameSourceDestinationError,
  IdempotencyKeyReusedError,
} from '../../domain/errors';
import { AuditEntryInput, AuditLogPort } from '../ports/audit-log.port';
import { RequestMeta } from '../../../../common/audit';
import { recordRejection } from './audit';

export interface TransferMoneyCommand {
  sourceAccountId: string;
  destinationAccountNumber: string;
  initiatedByUserId: string;
  amount: string;
  idempotencyKey: string;
  description?: string;
  /** IP, User-Agent, requestId cho nhật ký kiểm toán. */
  meta?: RequestMeta;
}

const MAX_VND = 999_999_999_999_999_999n;

export class TransferMoneyUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWorkPort,
    private readonly auditLog?: AuditLogPort,
  ) { }

  async execute(command: TransferMoneyCommand): Promise<TransferExecutionResult> {
    const entry = {
      action: 'TRANSFER' as const,
      userId: command.initiatedByUserId,
      accountId: command.sourceAccountId,
      counterparty: command.destinationAccountNumber,
      amount: command.amount,
      idempotencyKey: command.idempotencyKey,
      meta: command.meta,
    } satisfies Omit<AuditEntryInput, 'outcome'>;
    try {
      return await this.run(command, entry);
    } catch (error) {
      await recordRejection(this.auditLog, entry, error);
      throw error;
    }
  }

  private run(
    command: TransferMoneyCommand,
    entry: Omit<AuditEntryInput, 'outcome'>,
  ): Promise<TransferExecutionResult> {
    return this.unitOfWork.execute(async (ctx: MoneyMovementTransactionContext) => {
      const destSnapshot = await ctx.accounts.findByAccountNumber(command.destinationAccountNumber);
      if (!destSnapshot) {
        throw new AccountNotFoundError('Destination account not found');
      }

      if (destSnapshot.id === command.sourceAccountId) {
        throw new SameSourceDestinationError();
      }

      const [firstId, secondId] =
        command.sourceAccountId < destSnapshot.id
          ? [command.sourceAccountId, destSnapshot.id]
          : [destSnapshot.id, command.sourceAccountId];

      const [firstAccount, secondAccount] = await ctx.accounts.lockPairForUpdate(
        firstId,
        secondId,
      );
      const sourceAccount = firstId === command.sourceAccountId ? firstAccount : secondAccount;
      const destAccount = firstId === command.sourceAccountId ? secondAccount : firstAccount;

      if (!sourceAccount || sourceAccount.userId !== command.initiatedByUserId) {
        throw new AccountNotFoundError('Source account not found');
      }
      // Authorize ownership before returning a previous result. Account state
      // only gates new transfers, not replay of an already completed transfer.
      const existingTransfer = await ctx.transfers.findBySourceAndIdempotencyKey(
        command.sourceAccountId,
        command.idempotencyKey,
      );

      if (existingTransfer) {
        // A replay must be the same request. Otherwise the caller would read
        // an earlier transfer as success for money that never moved.
        const isSameRequest =
          existingTransfer.destinationAccountId === destSnapshot.id &&
          existingTransfer.amount === command.amount &&
          (existingTransfer.description ?? null) === (command.description ?? null);
        if (!isSameRequest) {
          throw new IdempotencyKeyReusedError();
        }
        await ctx.audit.record({ ...entry, outcome: 'REPLAYED', referenceId: existingTransfer.id });
        return { transfer: existingTransfer, isReplay: true };
      }

      if (sourceAccount.status === 'CLOSED') {
        throw new AccountClosedError('Source account is closed');
      }

      if (!destAccount || destAccount.status === 'CLOSED') {
        throw new AccountNotFoundError('Destination account not found');
      }

      const sourceBalance = Money.fromString(sourceAccount.currentBalance);
      const destBalance = Money.fromString(destAccount.currentBalance);
      const transferAmount = Money.fromString(command.amount, { allowZero: false });

      if (!sourceBalance.isGreaterThanOrEqual(transferAmount)) {
        throw new InsufficientFundsError();
      }

      const newSourceBalance = sourceBalance.subtract(transferAmount).toDecimalString();
      const newDestBalanceMoney = destBalance.add(transferAmount);
      if (BigInt(newDestBalanceMoney.toDecimalString()) > MAX_VND) {
        throw new ValidationError([
          { field: 'amount', reason: 'amount_out_of_range' },
        ]);
      }
      const newDestBalance = newDestBalanceMoney.toDecimalString();

      await ctx.accounts.updateBalance(sourceAccount.id, newSourceBalance);
      await ctx.accounts.updateBalance(destAccount.id, newDestBalance);

      const transferRecord = await ctx.transfers.create({
        sourceAccountId: sourceAccount.id,
        destinationAccountId: destAccount.id,
        initiatedByUserId: command.initiatedByUserId,
        amount: command.amount,
        idempotencyKey: command.idempotencyKey,
        description: command.description ?? null,
      });

      const entries = [
        {
          accountId: sourceAccount.id,
          transferId: transferRecord.id,
          transactionType: 'DEBIT' as const,
          referenceType: 'TRANSFER_OUT' as const,
          amount: command.amount,
          balanceAfter: newSourceBalance,
          description: command.description ?? null,
        },
        {
          accountId: destAccount.id,
          transferId: transferRecord.id,
          transactionType: 'CREDIT' as const,
          referenceType: 'TRANSFER_IN' as const,
          amount: command.amount,
          balanceAfter: newDestBalance,
          description: command.description ?? null,
        },
      ];

      await ctx.transactions.createMany(entries);
      await ctx.audit.record({ ...entry, outcome: 'SUCCEEDED', referenceId: transferRecord.id });
      return { transfer: transferRecord, isReplay: false };
    });
  }
}
