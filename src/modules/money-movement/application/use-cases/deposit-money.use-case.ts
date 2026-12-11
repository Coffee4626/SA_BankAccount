import { Money } from '../../../../common/domain/value-objects/money.value-object';
import { ValidationError } from '../../../../common/domain/errors/common.errors';
import { UnitOfWorkPort, CashTransactionResult } from '../ports/unit-of-work.port';
import { AccountNotFoundError, AccountClosedError } from '../../domain/errors';
import { findCashReplay } from './cash-idempotency';

export interface DepositMoneyCommand {
  accountId: string;
  userId: string;
  amount: string;
  description?: string;
  /** Tuỳ chọn. Gửi lại cùng key → trả giao dịch cũ, không nạp lần hai. */
  idempotencyKey?: string;
}

const MAX_VND = 999_999_999_999_999_999n;

export class DepositMoneyUseCase {
  constructor(private readonly unitOfWork: UnitOfWorkPort) {}

  async execute(command: DepositMoneyCommand): Promise<CashTransactionResult> {
    return this.unitOfWork.execute(async (ctx) => {
      const account = await ctx.accounts.lockForUpdate(command.accountId);
      if (!account || account.userId !== command.userId) {
        throw new AccountNotFoundError();
      }
      // Kiểm tra key trước trạng thái tài khoản: gửi lại một giao dịch đã xong vẫn
      // nhận lại kết quả cũ kể cả khi tài khoản vừa bị đóng (giống chuyển tiền).
      const replay = await findCashReplay(ctx, account.id, command.idempotencyKey, {
        referenceType: 'CASH_DEPOSIT',
        amount: command.amount,
        description: command.description,
      });
      if (replay) return { transaction: replay, isReplay: true };

      if (account.status === 'CLOSED') {
        throw new AccountClosedError();
      }

      const currentMoney = Money.fromString(account.currentBalance);
      const depositMoney = Money.fromString(command.amount, { allowZero: false });
      const newBalanceMoney = currentMoney.add(depositMoney);
      if (BigInt(newBalanceMoney.toDecimalString()) > MAX_VND) {
        throw new ValidationError([{ field: 'amount', reason: 'amount_out_of_range' }]);
      }
      const newBalance = newBalanceMoney.toDecimalString();

      await ctx.accounts.updateBalance(account.id, newBalance);
      const transaction = await ctx.transactions.create({
        accountId: account.id,
        transactionType: 'CREDIT',
        referenceType: 'CASH_DEPOSIT',
        amount: command.amount,
        balanceAfter: newBalance,
        description: command.description ?? null,
        idempotencyKey: command.idempotencyKey ?? null,
      });
      return { transaction, isReplay: false };
    });
  }
}
