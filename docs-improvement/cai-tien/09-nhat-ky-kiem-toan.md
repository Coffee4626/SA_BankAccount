# 09. Nhật ký kiểm toán cho giao dịch tiền

**Mảng:** bảo mật · **Đợt 3** · commit `512605f`, `9b605b5`, `c830c41`; gộp 1 câu SQL `d28ec49`

**Kết quả:** mỗi lệnh tiền có đúng 1 dòng nhật ký, DB chặn sửa/xoá. Bản đầu làm rút tiền chậm 11–17%; ghi 1 câu SQL: rút +45%, chuyển +68% so với trước đợt 3 ([02 §3](../02-ket-qua-do.md#3-đợt-3)).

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

**DB**: migration `20261212100000_add_audit_logs`:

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

**Use case**: `withdraw-money.use-case.ts` (nạp, chuyển tương tự):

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

**Ghi tiền + nhật ký trong 1 câu SQL**: `prisma-unit-of-work.ts`, `ledger.recordCash` (chuyển tiền: `recordTransfer`, thêm 2 số dư, lệnh chuyển, 2 dòng sổ cái):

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

Bản đầu ghi nhật ký bằng câu riêng, sau khi đã khoá tài khoản → khoá giữ lâu hơn 1 lượt gửi/nhận, debit đỉnh −17% ([02 §3.1](../02-ket-qua-do.md#31-chi-phí-bản-đầu)). Gộp lại, mỗi lần ghi tiền còn 1 câu ghi sau khi khoá (trước đợt 3: nạp/rút 2 câu ghi, chuyển 4 câu ghi; chưa tính câu tìm `Idempotency-Key` và `COMMIT`, xem bảng ở [Chi phí](#chi-phí)). `id` do app sinh, `updated_at` đặt trong SQL vì `@updatedAt` của Prisma không áp dụng cho câu SQL thô.

**Lấy IP, User-Agent, request id**: decorator mới `@RequestMetadata()` (`common/http/decorators`), controller truyền vào command:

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

Đo cùng setting Phase 1, cùng session ([02 §3](../02-ket-qua-do.md#3-đợt-3)):

| Bản | debit đỉnh | transfer đỉnh |
| :--- | ---: | ---: |
| Trước đợt 3 | 123,8 RPS | 168,1 RPS |
| Nhật ký ghi bằng câu riêng | 110,4 (−11%) | 155,2 (−8%) |
| **Gộp 1 câu SQL** | **179,5 (+45%)** | **282,0 (+68%)** |

![Hình 1](../images/hinh-dot-3.png)

**Hình 1: Chi phí nhật ký và cách sửa (lần đo 4).** (a) Mức cao nhất. (b) p95 khi mọi người rút cùng một tài khoản, thang log.

Bản đầu: câu `INSERT` nhật ký chạy khi đang giữ khoá tài khoản → khoá giữ lâu hơn. Gộp 1 câu: khoá ngắn hơn cả trước đợt 3, Node làm ít việc hơn mỗi request.

Vì sao vượt cả trước đợt 3: khi nhiều lệnh cùng chờ một tài khoản, đỉnh RPS ≈ 1 / thời gian giữ khoá. Ghi một dòng trong PostgreSQL chỉ mất vài micro giây; thời gian giữ khoá chủ yếu là các lượt gửi/nhận giữa Node và DB. Bản gộp không chỉ gộp câu nhật ký mà gộp cả các câu ghi có từ trước đợt 3. Số lượt gửi/nhận sau khi đã giữ khoá:

| Lệnh | Trước đợt 3 | Đợt 3 bản đầu | Gộp 1 câu |
| :--- | :---: | :---: | :---: |
| Nạp/rút | `UPDATE` số dư, `INSERT` sổ cái, `COMMIT` = **3** | + `INSERT` nhật ký = **4** | câu gộp, `COMMIT` = **2** |
| Chuyển tiền | `UPDATE` ×2, `INSERT` lệnh chuyển, `INSERT` 2 dòng sổ cái, `COMMIT` = **5** | + `INSERT` nhật ký = **6** | câu gộp, `COMMIT` = **2** |

Có `Idempotency-Key` thì mỗi cột thêm 1 câu tìm khoá (chuyển tiền luôn có). Chuyển tiền bớt nhiều lượt hơn (6 → 3) nên tăng nhiều hơn nạp/rút (3 → 2, có khoá thì 4 → 3): +68% so với +45%. Bảng đầy đủ cho chuyển tiền từ bản gốc: [03](03-chuyen-tien-gop-sql.md#vấn-đề).
