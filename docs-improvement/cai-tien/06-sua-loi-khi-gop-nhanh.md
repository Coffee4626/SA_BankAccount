# Những gì phải sửa khi gộp các nhánh cải tiến

Các PR #1–#5 và #7 được làm song song, mỗi PR tự chạy đúng trên nhánh của nó. Khi gộp chung vào nhánh `improvement/integration`, có 3 xung đột chữ và 4 lỗi chỉ lộ ra khi chạy chung. Trang này ghi lại từng chỗ.

## 1. Thứ tự gộp

| Bước | Nhánh | Nội dung | Xung đột |
| :--- | :--- | :--- | :--- |
| 1 | `feat/idempotency-payload-check` (PR #7) | Từ chối key dùng lại | Không |
| 2 | `docs/performance-scaling-reports` (PR #4) | Gồm luôn PR #1, #2, #3 vì các PR này xếp chồng lên nhau | `transfer-money.use-case.ts` (phần import) |
| 3 | `perf/bulkhead` (PR #5) | Bulkhead bcrypt | `.env.example`, `docker-compose.yml`, `env.schema.ts` |

Do PR #4 chứa toàn bộ commit của #1, #2, #3, chỉ cần gộp #4. Các PR #1–#3 có thể đóng lại.

## 2. Xung đột chữ

- **`transfer-money.use-case.ts`**: PR #7 thêm `IdempotencyKeyReusedError` vào import, PR #2 sửa định dạng cùng khối import. Giữ cả hai.
- **`BCRYPT_ROUNDS` ở 3 file cấu hình**: PR #3 hạ xuống `10`, PR #5 (làm trước khi có PR #3) vẫn để `12` và thêm 3 biến bulkhead. Kết quả gộp: `BCRYPT_ROUNDS=10` **cộng** 3 biến bulkhead.

## 3. Lỗi chỉ lộ ra khi chạy chung

| # | Lỗi | Do đâu | Cách sửa | Commit |
| :---: | :--- | :--- | :--- | :---: |
| 1 | Email không tồn tại trả lời chậm hơn email có thật ~4 lần → đoán được email nào đã đăng ký | Hash giả trong `LoginUseCase` viết cứng 12 vòng, PR #3 hạ hash thật xuống 10 vòng | Tạo hash giả lúc khởi động bằng chính `PasswordHasher`. Chi tiết: [03-bcrypt-rounds.md](03-bcrypt-rounds.md#4c-lỗi-bảo-mật-phát-sinh-và-đã-sửa-khi-gộp-nhánh) | `8f6038b` |
| 2 | `app.config.ts` vẫn để mặc định `"12"` trong khi `env.schema.ts` là `10` | PR #3 sót một file | Đổi thành `"10"` (thực tế `ConfigModule` ghi giá trị đã kiểm tra vào `process.env` nên chạy vẫn đúng, nhưng hai chỗ phải khớp nhau) | `8f6038b` |
| 3 | Unit test không chạy code chuyển tiền mới | PR #2 khai báo `lockPairForUpdate?`, `createMany?` là tuỳ chọn, kèm nhánh dự phòng kiểu cũ | Bắt buộc 2 hàm, bỏ nhánh dự phòng, cài vào `FakeUnitOfWork` | `bc57894` |
| 4 | 6 integration test trả `503 AUTH_CAPACITY_EXCEEDED` | PR #5 thêm cấu hình bulkhead, test vẫn tạo hasher với `{ bcryptRounds: 4 }` | Truyền đủ cấu hình, tắt bulkhead trong test | `cb84274` |
| 5 | `banking-flow.spec.ts` fail (có sẵn từ `main`) | Adapter Prisma ép kiểu `as unknown as`, nên số tiền lúc chạy là `Prisma.Decimal` chứ không phải `string` như khai báo | Đổi `Decimal` → `string` ngay trong adapter (`toTransferRecord`, `toTransactionEntryRecord`) | `fa633fe` |

Ví dụ cho lỗi 5 — `src/modules/money-movement/infrastructure/persistence/prisma-unit-of-work.ts`:

```ts
// Trước: kiểu nói là string, nhưng giá trị thật vẫn là Prisma.Decimal
return record as unknown as TransactionEntryRecord;

// Sau
return toTransactionEntryRecord(record);

function toTransactionEntryRecord(record: { amount: DecimalLike; balanceAfter: DecimalLike; /* ... */ }) {
  return { ...record, amount: record.amount.toString(), balanceAfter: record.balanceAfter.toString() };
}
```

JSON trả về cho client không đổi (Prisma vốn đã in `Decimal` thành chuỗi), nên không ảnh hưởng API.

## 4. Kết quả kiểm thử sau khi gộp

| Bộ test | `main` trước khi gộp | Nhánh gộp |
| :--- | :---: | :---: |
| Unit (`npm test`) | 172/172 | **178/178** |
| Integration (`jest.integration.config.js`, PostgreSQL 15) | 45/46 | **46/46** |
| E2E HTTP (`npm run test:e2e`) | 6/6 | **8/8** |
| Swagger contract (`npm run test:swagger`) | đạt | **đạt** |
