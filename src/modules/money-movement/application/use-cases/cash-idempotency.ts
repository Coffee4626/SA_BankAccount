import {
  MoneyMovementTransactionContext,
  TransactionEntryRecord,
  TransactionReferenceType,
} from '../ports/unit-of-work.port';
import { IdempotencyKeyReusedError } from '../../domain/errors';

export interface CashRequest {
  referenceType: TransactionReferenceType;
  amount: string;
  description?: string | null;
}

/**
 * Nạp/rút gửi kèm Idempotency-Key: tìm giao dịch cũ cùng (tài khoản, key).
 * - Không có key hoặc chưa có giao dịch cũ → null (thực hiện như bình thường).
 * - Có giao dịch cũ, cùng loại, số tiền, mô tả → trả lại giao dịch cũ (không cộng/trừ lần hai).
 * - Có giao dịch cũ nhưng khác nội dung → IdempotencyKeyReusedError (409).
 *
 * Phải gọi SAU khi đã khoá dòng tài khoản (lockForUpdate): hai request cùng key chạy
 * lần lượt, request sau luôn thấy giao dịch của request trước.
 */
export async function findCashReplay(
  ctx: MoneyMovementTransactionContext,
  accountId: string,
  idempotencyKey: string | undefined,
  request: CashRequest,
): Promise<TransactionEntryRecord | null> {
  if (!idempotencyKey) return null;
  const existing = await ctx.transactions.findByAccountAndIdempotencyKey(accountId, idempotencyKey);
  if (!existing) return null;
  const isSameRequest =
    existing.referenceType === request.referenceType &&
    existing.amount === request.amount &&
    (existing.description ?? null) === (request.description ?? null);
  if (!isSameRequest) throw new IdempotencyKeyReusedError();
  return existing;
}
