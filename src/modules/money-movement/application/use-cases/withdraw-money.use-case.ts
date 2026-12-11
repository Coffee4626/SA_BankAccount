import { Money } from '../../../../common/domain/value-objects/money.value-object';
import { UnitOfWorkPort, CashTransactionResult } from '../ports/unit-of-work.port';
import { AccountNotFoundError, AccountClosedError, InsufficientFundsError } from '../../domain/errors';
import { findCashReplay } from './cash-idempotency';

export interface WithdrawMoneyCommand {
  accountId: string;
  userId: string;
  amount: string;
  description?: string;
  /** Tuỳ chọn. Gửi lại cùng key → trả giao dịch cũ, không rút lần hai. */
  idempotencyKey?: string;
}

export class WithdrawMoneyUseCase {
  constructor(private readonly unitOfWork: UnitOfWorkPort) {}

  async execute(command: WithdrawMoneyCommand): Promise<CashTransactionResult> {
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
      if (replay) return { transaction: replay, isReplay: true };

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
      return { transaction, isReplay: false };
    });
  }
}
