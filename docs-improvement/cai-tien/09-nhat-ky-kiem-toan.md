# 09 — Nhật ký kiểm toán cho giao dịch tiền

**Mảng:** bảo mật · **Đợt 3** · commit `25b186a`, `a185b58`, `30cb34c`; gộp 1 câu SQL `3348914`

## Vấn đề

Phase 1 không ghi lại ai đã nạp, rút, chuyển tiền, từ IP nào. Request bị từ chối (rút quá số dư, chuyển vào tài khoản không tồn tại) không để lại dấu vết. Có tranh chấp hoặc tài khoản bị chiếm thì không truy được.

## Thiết kế

| Câu hỏi | Chọn | Vì sao |
| :--- | :--- | :--- |
| Ghi gì | Mỗi request nạp/rút/chuyển: user, tài khoản, số tài khoản nhận, số tiền, kết quả, mã lỗi, `Idempotency-Key`, IP, User-Agent, request id | Trả lời được "ai, làm gì, từ đâu, ra sao" |
| Thành công ghi ở đâu | **Trong cùng transaction** với tiền | Tiền đổi thì chắc chắn có dòng nhật ký, và ngược lại |
| Bị từ chối ghi ở đâu | Sau khi transaction rollback, ghi riêng | Transaction đã huỷ, không ghi chung được |
| Ghi lỗi thì sao | Chỉ log, không ném lỗi | Lỗi nhật ký không được che lỗi gốc trả cho client |
| Có khoá ngoại không | Không | Request bị từ chối có thể mang id tài khoản không tồn tại |
| Có sửa/xoá được không | Không: trigger trong DB chặn `UPDATE`, `DELETE` | Kể cả code ứng dụng bị lỗi hay bị lợi dụng cũng không sửa được |

Kết quả mỗi dòng (`outcome`):

| Giá trị | Khi nào |
| :--- | :--- |
| `SUCCEEDED` | Tiền đã đổi. `reference_id` = id giao dịch hoặc lệnh chuyển |
| `REPLAYED` | Gửi lại cùng `Idempotency-Key`, trả kết quả cũ. `reference_id` trỏ về giao dịch cũ |
| `REJECTED` | Bị từ chối. `error_code` = mã lỗi trả cho client (`INSUFFICIENT_FUNDS`, `ACCOUNT_NOT_FOUND`...) |

## Code thay đổi

**DB** — migration `20261212100000_add_audit_logs`:

```sql
CREATE TABLE "audit_logs" (
    "id" BIGSERIAL NOT NULL,
    "action" "AuditAction" NOT NULL,      -- CASH_DEPOSIT | CASH_WITHDRAWAL | TRANSFER
    "outcome" "AuditOutcome" NOT NULL,    -- SUCCEEDED | REPLAYED | REJECTED
    "user_id" TEXT NOT NULL,
    "account_id" TEXT,
    "counterparty" TEXT,                  -- số tài khoản nhận (chuyển tiền)
    "amount" DECIMAL(18,0),
    "reference_id" TEXT,
    "error_code" VARCHAR(64),
    "idempotency_key" VARCHAR(128),
    "ip" VARCHAR(64), "user_agent" VARCHAR(256), "request_id" VARCHAR(64),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, ...
);

CREATE TRIGGER audit_logs_no_update_delete
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION audit_logs_append_only();   -- RAISE EXCEPTION
```

**Use case** — `withdraw-money.use-case.ts` (nạp, chuyển tương tự):

```ts
async execute(command) {
  const entry = { action: 'CASH_WITHDRAWAL', userId, accountId, amount, idempotencyKey, meta: command.meta };
  try {
    return await this.run(command, entry);          // bên trong: ctx.ledger.recordCash({ entry: ..., audit: entry })
  } catch (error) {
    await recordRejection(this.auditLog, entry, error);   // ngoài transaction, outcome REJECTED + errorCode
    throw error;
  }
}
```

**Ghi tiền + nhật ký trong 1 câu SQL** — `prisma-unit-of-work.ts`, `ledger.recordCash` (chuyển tiền: `recordTransfer`, thêm 2 số dư, lệnh chuyển, 2 dòng sổ cái):

```sql
WITH account AS (
  UPDATE bank_accounts SET current_balance = $balance, updated_at = now()
  WHERE id = $accountId RETURNING id
), entry AS (
  INSERT INTO financial_transactions (id, account_id, ...) SELECT $id, account.id, ... FROM account
  RETURNING *
), audit AS (
  INSERT INTO audit_logs (action, outcome, ..., reference_id) SELECT 'CASH_WITHDRAWAL', 'SUCCEEDED', ..., entry.id FROM entry
)
SELECT ... FROM entry;
```

Bản đầu ghi nhật ký bằng câu riêng, sau khi đã khoá tài khoản → khoá giữ lâu hơn 1 lượt gửi/nhận, debit đỉnh −17% ([04 §2](../04-do-bo-sung.md#2-chi-phí-của-đợt-3)). Gộp lại, mỗi lần ghi tiền còn 1 câu sau khi khoá (trước đợt 3: nạp/rút 2 câu, chuyển 4 câu). `id` do app sinh, `updated_at` đặt trong SQL vì `@updatedAt` của Prisma không áp dụng cho câu SQL thô.

**Lấy IP, User-Agent, request id** — decorator mới `@RequestMetadata()` (`common/http/decorators`), controller truyền vào command:

```ts
async createTransaction(..., @RequestMetadata() meta: RequestMeta) {
  const command = { accountId, userId: user.sub, amount, description, idempotencyKey, meta };
```

IP lấy từ `request.ip`. Đứng sau proxy thì phải bật `trust proxy` để có IP thật (giống giới hạn theo IP ở [05](05-chong-do-mat-khau.md)).

## Kiểm tra

| Test | Kiểm gì |
| :--- | :--- |
| Unit `audit-log.spec.ts` | Đúng `outcome`, `errorCode`, `referenceId` cho nạp, rút, chuyển, gửi lại; lỗi không phải lỗi nghiệp vụ ghi `INTERNAL_ERROR` rồi ném lại lỗi gốc |
| Integration `audit-log.spec.ts` (PostgreSQL thật) | Rút quá số dư: 1 dòng `REJECTED`, số dư không đổi. 3 lệnh chuyển đồng thời: đúng 3 dòng, mỗi dòng trỏ đúng lệnh. `UPDATE`/`DELETE` bị DB từ chối |
| E2E | Qua HTTP thật: `request_id` trong nhật ký trùng header `X-Request-Id`, có IP, User-Agent |

## Chi phí

Đo cùng setting Phase 1, cùng session ([04 §2](../04-do-bo-sung.md#2-chi-phí-của-đợt-3), [§3](../04-do-bo-sung.md#3-ghi-1-câu-sql)):

| Bản | debit đỉnh | transfer đỉnh |
| :--- | ---: | ---: |
| Trước đợt 3 | 123,8 RPS | 168,1 RPS |
| Nhật ký ghi bằng câu riêng | 110,4 (−11%) | 155,2 (−8%) |
| **Gộp 1 câu SQL** | **179,5 (+45%)** | **282,0 (+68%)** |

Bản đầu: câu `INSERT` nhật ký chạy khi đang giữ khoá tài khoản → khoá giữ lâu hơn. Gộp 1 câu: khoá ngắn hơn cả trước đợt 3, Node làm ít việc hơn mỗi request.
