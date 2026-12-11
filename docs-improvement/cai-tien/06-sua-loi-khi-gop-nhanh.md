# 06 — Sửa lỗi khi gộp nhánh

Các PR làm song song, mỗi PR chạy đúng trên nhánh riêng. Gộp vào `improvement/integration` lộ ra 2 chỗ xung đột và 5 lỗi.

## Thứ tự gộp

| Bước | Nhánh | Xung đột |
| :--- | :--- | :--- |
| 1 | PR #7 `feat/idempotency-payload-check` | Không |
| 2 | PR #4 `docs/performance-scaling-reports` (gồm #1, #2, #3 — các PR xếp chồng) | Import trong `transfer-money.use-case.ts` |
| 3 | PR #5 `perf/bulkhead` | `.env.example`, `docker-compose.yml`, `env.schema.ts` |

PR #1–#3 nằm trọn trong #4 → có thể đóng.

## Xung đột

- **Import `transfer-money.use-case.ts`:** #7 thêm `IdempotencyKeyReusedError`, #2 đổi định dạng. Giữ cả hai.
- **`BCRYPT_ROUNDS`:** #3 để 10, #5 (làm trước #3) để 12 và thêm 3 biến bulkhead. Chốt: 10 + 3 biến bulkhead.

## Lỗi

| # | Lỗi | Nguyên nhân | Sửa | Commit |
| :---: | :--- | :--- | :--- | :---: |
| 1 | Email không tồn tại trả lời chậm hơn ~4 lần → đoán được email đã đăng ký | Hash giả trong login viết cứng 12 vòng, #3 hạ hash thật xuống 10 | Tạo hash giả lúc khởi động bằng `PasswordHasher` ([03](03-bcrypt-rounds.md#lỗi-bảo-mật-phát-sinh-đã-sửa-khi-gộp)) | `8f6038b` |
| 2 | `app.config.ts` mặc định `"12"`, `env.schema.ts` là `10` | #3 sót một file | Đổi `"10"` (chạy vẫn đúng vì `ConfigModule` ghi giá trị đã kiểm tra vào `process.env`, nhưng phải khớp) | `8f6038b` |
| 3 | Unit test không chạy code chuyển tiền mới | #2 để `lockPairForUpdate?`, `createMany?` tuỳ chọn + nhánh cũ | Bắt buộc 2 hàm, bỏ nhánh cũ, cài vào `FakeUnitOfWork` | `bc57894` |
| 4 | 6 integration test trả `503` | Test tạo hasher thiếu cấu hình bulkhead của #5 | Truyền đủ, tắt bulkhead trong test | `cb84274` |
| 5 | `banking-flow.spec.ts` fail (có sẵn từ `main`) | Adapter Prisma ép kiểu `as unknown as` → số tiền là `Decimal`, không phải `string` | Đổi `Decimal` → `string` trong adapter | `fa633fe` |

Lỗi 5 — `prisma-unit-of-work.ts`:

```ts
// Trước: khai báo string, giá trị thật là Prisma.Decimal
return record as unknown as TransactionEntryRecord;

// Sau
return toTransactionEntryRecord(record);

function toTransactionEntryRecord(record: { amount: DecimalLike; balanceAfter: DecimalLike; /* ... */ }) {
  return { ...record, amount: record.amount.toString(), balanceAfter: record.balanceAfter.toString() };
}
```

JSON trả cho client không đổi (Prisma vốn in `Decimal` thành chuỗi).

## Test sau khi gộp

| Bộ test | `main` | Nhánh gộp |
| :--- | :---: | :---: |
| Unit | 172/172 | **178/178** |
| Integration (PostgreSQL 15) | 45/46 | **46/46** |
| E2E HTTP | 6/6 | **8/8** |
| Swagger | đạt | **đạt** |
