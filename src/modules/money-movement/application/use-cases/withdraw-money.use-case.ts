import { Money } from '../../../../common/domain/value-objects/money.value-object';
import { UnitOfWorkPort, CashTransactionResult } from '../ports/unit-of-work.port';
import { AccountNotFoundError, AccountClosedError, InsufficientFundsError } from '../../domain/errors';
import { findCashReplay } from './cash-idempotency';
import { AuditEntryInput, AuditLogPort } from '../ports/audit-log.port';
import { RequestMeta } from '../../../../common/audit';
import { recordRejection } from './audit';

export interface WithdrawMoneyCommand {
  accountId: string;
  userId: string;
  amount: string;
  description?: string;
  /** Tuỳ chọn. Gửi lại cùng key → trả giao dịch cũ, không rút lần hai. */
  idempotencyKey?: string;
  /** IP, User-Agent, requestId cho nhật ký kiểm toán. */
  meta?: RequestMeta;
}

export class WithdrawMoneyUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWorkPort,
    private readonly auditLog?: AuditLogPort,
  ) {}

  async execute(command: WithdrawMoneyCommand): Promise<CashTransactionResult> {
    const entry = {
      action: 'CASH_WITHDRAWAL' as const,
      userId: command.userId,
      accountId: command.accountId,
      amount: command.amount,
      idempotencyKey: command.idempotencyKey ?? null,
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
    command: WithdrawMoneyCommand,
    entry: Omit<AuditEntryInput, 'outcome'>,
  ): Promise<CashTransactionResult> {
    return this.unitOfWork.execute(async (ctx) => {
      const account = await ctx.accounts.lockForUpdate(command.accountId);
      if (!account || account.userId !== command.userId) {
        throw new AccountNotFoundError();
      }
      const replay = await findCashReplay(ctx, account.id, command.idempotencyKey, {
        referenceType: 'CASH_WITHDRAWAL',
        amount: command.amount,
        description: command.description,
      });
      if (replay) {
        await ctx.audit.record({ ...entry, outcome: 'REPLAYED', referenceId: replay.id });
        return { transaction: replay, isReplay: true };
      }

      if (account.status === 'CLOSED') {
        throw new AccountClosedError();
      }

      const currentMoney = Money.fromString(account.currentBalance);
      const withdrawMoney = Money.fromString(command.amount, { allowZero: false });
      if (!currentMoney.isGreaterThanOrEqual(withdrawMoney)) {
        throw new InsufficientFundsError();
      }

      const newBalance = currentMoney.subtract(withdrawMoney).toDecimalString();
      await ctx.accounts.updateBalance(account.id, newBalance);
      const transaction = await ctx.transactions.create({
        accountId: account.id,
        transactionType: 'DEBIT',
        referenceType: 'CASH_WITHDRAWAL',
        amount: command.amount,
        balanceAfter: newBalance,
        description: command.description ?? null,
        idempotencyKey: command.idempotencyKey ?? null,
      });
      await ctx.audit.record({ ...entry, outcome: 'SUCCEEDED', referenceId: transaction.id });
      return { transaction, isReplay: false };
    });
  }
}
