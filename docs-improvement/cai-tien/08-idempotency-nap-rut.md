# 08. `Idempotency-Key` cho nạp/rút tiền

**Mảng:** nghiệp vụ · **Đợt 2** · commit `f78f3a2`

**Kết quả:** gửi lại cùng key → `200` + giao dịch cũ, số dư không đổi; 5 request cùng key gửi đồng thời chỉ rút 1 lần.

## Vấn đề

Chuyển tiền có `Idempotency-Key` ([07](07-idempotency-chuyen-tien.md)), nạp/rút thì không. Mạng rớt sau khi server đã rút tiền, client gửi lại → rút hai lần.

## Code thay đổi

**DB**: migration `20261211230000_add_transaction_idempotency_key`:

```sql
ALTER TABLE "financial_transactions" ADD COLUMN "idempotency_key" VARCHAR(128);
CREATE UNIQUE INDEX "financial_transactions_account_id_idempotency_key_key"
    ON "financial_transactions"("account_id", "idempotency_key");
```

Cột cho phép `NULL`: giao dịch cũ và giao dịch không gửi key không bị ràng buộc.

**Kiểm tra lặp**: `money-movement/application/use-cases/cash-idempotency.ts`, dùng chung cho nạp và rút:

```ts
export async function findCashReplay(ctx, accountId, idempotencyKey, request) {
  if (!idempotencyKey) return null;                       // không gửi key → như cũ
  const existing = await ctx.transactions.findByAccountAndIdempotencyKey(accountId, idempotencyKey);
  if (!existing) return null;                             // key mới → thực hiện
  const isSameRequest =
    existing.referenceType === request.referenceType &&   // nạp vs rút
    existing.amount === request.amount &&
    (existing.description ?? null) === (request.description ?? null);
  if (!isSameRequest) throw new IdempotencyKeyReusedError();   // 409
  return existing;                                        // gửi lại → trả giao dịch cũ
}
```

**Use case**: `withdraw-money.use-case.ts` (nạp tương tự):

```ts
const account = await ctx.accounts.lockForUpdate(command.accountId);   // khoá dòng trước
if (!account || account.userId !== command.userId) throw new AccountNotFoundError();
const replay = await findCashReplay(ctx, account.id, command.idempotencyKey, {
  referenceType: 'CASH_WITHDRAWAL', amount: command.amount, description: command.description,
});
if (replay) return { transaction: replay, isReplay: true };
...
const transaction = await ctx.ledger.recordCash({ entry: { ..., idempotencyKey: command.idempotencyKey ?? null }, audit: entry });
return { transaction, isReplay: false };
```

- Kiểm tra **sau khi khoá dòng tài khoản** → 2 request cùng key chạy lần lượt, request sau luôn thấy giao dịch của request trước. Unique index là lớp chặn cuối.
- Kiểm tra key **trước** trạng thái tài khoản → gửi lại giao dịch đã xong vẫn nhận kết quả cũ dù tài khoản vừa đóng (giống chuyển tiền).
- Kết quả use case đổi từ `TransactionEntryRecord` sang `{ transaction, isReplay }`.

**Controller**: `transactions.controller.ts`: đọc header `Idempotency-Key` (tuỳ chọn, 16–128 ký tự), trả `201` khi tạo mới, `200` khi gửi lại.

## Kết quả

| Trường hợp | Trước | Sau |
| :--- | :--- | :--- |
| Gửi lại cùng key, cùng nội dung | Nạp/rút lần hai | `200`, giao dịch cũ, số dư không đổi |
| Cùng key, khác số tiền / mô tả / loại | Nạp/rút lần hai | `409 IDEMPOTENCY_KEY_REUSED` |
| 5 request rút cùng key gửi đồng thời | Rút 5 lần | Rút 1 lần, 4 request nhận lại giao dịch đó |
| Không gửi key | Bình thường | Bình thường (không đổi) |
| Key dưới 16 ký tự | | `400` |

## Kiểm tra

| Loại | Kiểm tra |
| :--- | :--- |
| Unit | Gửi lại → không cộng/trừ lần hai; khác `amount`/`description` → 409; không key → 2 giao dịch; gửi lại sau khi đóng tài khoản; key của lần nạp không dùng được để rút |
| Integration (PostgreSQL) | 5 request rút cùng key đồng thời → đúng 1 dòng sổ cái, số dư trừ 1 lần |
| E2E | `201` → `200` cùng dữ liệu → `409` khi đổi số tiền → `400` khi key ngắn |

## Giới hạn

- Header **tuỳ chọn** để client cũ và script đo Phase 1 vẫn chạy. Client mới nên luôn gửi.
- Thêm 1 câu `SELECT` theo unique index khi có key, rất nhẹ, không đo riêng.
