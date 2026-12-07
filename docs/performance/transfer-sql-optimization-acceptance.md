# Báo cáo Tối ưu Luồng Chuyển tiền (`TransferMoneyUseCase`)

## 1. Tại sao nghĩ đến việc sửa phần này?
Trong luồng chuyển tiền (`POST /api/v1/transfers`), toàn bộ thao tác phải chạy trong một transaction và sử dụng khóa dòng (`SELECT ... FOR UPDATE`) để đảm bảo đúng số dư và tránh deadlock.

Khi đọc code ở `TransferMoneyUseCase` và `PrismaUnitOfWork`, nhóm phát hiện **2 điểm gây chậm không cần thiết** trong lúc đang giữ khóa dòng:
1. **Khóa 2 tài khoản bằng 2 câu truy vấn rời nhau:** App gọi `lockForUpdate(firstId)`, chờ DB trả kết quả rồi mới gọi tiếp `lockForUpdate(secondId)`. Trong lúc chờ giữa 2 lần gọi, tài khoản thứ nhất bị giữ khóa `FOR UPDATE` lâu hơn mức cần thiết, khiến các giao dịch khác (đặc biệt khi nhiều người chuyển vào cùng 1 tài khoản — **Hot Account**) phải xếp hàng chờ lâu.
2. **Ghi 2 dòng sổ cái bằng 2 câu `INSERT` rời nhau:** Mỗi giao dịch chuyển tiền luôn ghi 2 dòng (`TRANSFER_OUT` và `TRANSFER_IN`) vào `financial_transactions`, nhưng code cũ gọi `transactions.create(...)` 2 lần tách biệt.

---

## 2. Đã sửa như thế nào?
Để giảm số lần giao tiếp với PostgreSQL từ **4 xuống còn 2 round-trip** mà vẫn giữ nguyên kiến trúc và không làm hỏng unit test cũ, nhóm sửa trên 3 file:

1. **`src/modules/money-movement/application/ports/unit-of-work.port.ts`**
   - Khai báo thêm 2 method tuỳ chọn (`?`) là `lockPairForUpdate?` và `createMany?` trong `MoneyMovementTransactionContext` (giữ `?` để tương thích với các mock trong unit test cũ).
2. **`src/modules/money-movement/infrastructure/persistence/prisma-unit-of-work.ts`**
   - **Gộp khóa 2 tài khoản (`lockPairForUpdate`):** Thay 2 câu `SELECT ... FOR UPDATE` thành 1 câu duy nhất:
     ```sql
     SELECT id, user_id AS "userId", current_balance::text AS "currentBalance", status
     FROM bank_accounts
     WHERE id IN ($1, $2)
     ORDER BY id ASC
     FOR UPDATE
     ```
     *(Giữ `ORDER BY id ASC` để đảm bảo thứ tự khóa tăng dần, tiếp tục triệt tiêu deadlock).*
   - **Gộp ghi sổ cái (`createMany`):** Dùng `tx.financialTransaction.createMany(...)` để chèn cả 2 dòng `DEBIT` và `CREDIT` trong 1 lần `INSERT`.
3. **`src/modules/money-movement/application/use-cases/transfer-money.use-case.ts`**
   - Chuyển sang gọi `lockPairForUpdate` và `createMany` (có nhánh fallback về `lockForUpdate` / `create` cho mock test).

---

## 3. Kết quả sau khi sửa so với ban đầu

### 3.1. Kết quả kiểm thử tự động
- `npm run build`: Thành công, 0 lỗi TypeScript.
- `npm test`: **25/25 test suites passed, 172/172 tests passed**.
- `npm run test:swagger`: Passed.

### 3.2. Kết quả đo tốc độ thực tế trên Kaggle (`conc = 100`, `reqs = 400`, `err = 0`)

| Kịch bản | Ban đầu | Sau khi tối ưu | Mức cải thiện |
| :--- | :---: | :---: | :---: |
| **`Transfer (No Contention)`** (`RPS` / `p95`) | `134.2` / `810.4ms` | **`152.8`** / **`667.5ms`** | **+13.9% RPS**, **-17.6% p95** |
| **`Transfer (Hot Account)`** (`RPS` / `p95`) | `80.4` / `1309.8ms` | **`92.7`** / **`1098.6ms`** | **+15.3% RPS**, **-16.1% p95** |
