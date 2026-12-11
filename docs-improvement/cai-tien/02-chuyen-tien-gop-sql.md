# Báo cáo Tối ưu Hiệu năng — Phần 2: Rút ngắn thời gian "khóa tài khoản" khi chuyển tiền

| Thông tin | Nội dung |
| :--- | :--- |
| **Dự án** | SA_BankAccount — Hệ thống quản lý tài khoản & giao dịch ngân hàng |
| **Chức năng được tối ưu** | Chuyển tiền (`POST /api/v1/transfers`) |
| **File thay đổi** | `unit-of-work.port.ts`, `prisma-unit-of-work.ts`, `transfer-money.use-case.ts` |
| **Nhánh** | `perf/transfer-sql-optimization` |
| **Môi trường đo** | Kaggle Notebook (~4 vCPU), Node.js 24, PostgreSQL 15 |
| **Người làm** | Wind-ltt06 — PR #2 |

> **Lưu ý khi đọc số liệu trong file này.** Đây là phép đo riêng của Wind-ltt06 khi làm PR, dùng cách đo khác với bộ đo chung của nhóm
> (40 user × 10 triệu VND, mỗi mức tải chỉ chạy vài trăm request, `UV_THREADPOOL_SIZE = 16`). Vì vậy số ở đây chỉ dùng để thấy xu hướng khi chọn tham số.
> Số so sánh chính thức giữa bản gốc và bản cải tiến nằm ở [02-ket-qua-do.md](../02-ket-qua-do.md), đo bằng [bộ đo chung](../01-cach-do.md).

---

## 1. Vấn đề nằm ở đâu?

### 1.1. Hình dung bằng ví dụ đời thường

Hãy tưởng tượng mỗi tài khoản là một **két sắt**, và mỗi lần chuyển tiền, nhân viên phải:

1. Đi lấy chìa khóa **két A** → quay về.
2. Đi lấy chìa khóa **két B** → quay về.
3. Cập nhật số dư.
4. Ghi **sổ cái dòng 1** (A bị trừ tiền) → quay về.
5. Ghi **sổ cái dòng 2** (B được cộng tiền) → quay về.
6. Trả chìa khóa.

Trong suốt các bước trên, **két A đã bị khóa ngay từ bước 1**. Nếu có 100 người khác đang chờ dùng két đó (Hot Account), mỗi chuyến "đi – về" thừa đều làm cả hàng phải chờ lâu thêm.

Cách hợp lý hơn là **lấy cả 2 chìa khóa trong 1 chuyến**, và **ghi cả 2 dòng sổ cái trong 1 lần**.

### 1.2. Trong code thực tế

```mermaid
flowchart LR
    subgraph Before["Bản gốc: 4 round-trip trong lúc khóa"]
        A1["Khóa tài khoản 1"] --> A2["Khóa tài khoản 2"] --> A3["Ghi sổ cái dòng 1"] --> A4["Ghi sổ cái dòng 2"]
    end
    subgraph After["Sau khi sửa: 2 round-trip trong lúc khóa"]
        B1["Khóa cả 2 tài khoản (1 lệnh)"] --> B2["Ghi cả 2 dòng sổ cái (1 lệnh)"]
    end
```

| Bước | Bản gốc | Sau khi sửa |
| :--- | :--- | :--- |
| Khóa 2 tài khoản | 2 lệnh `SELECT ... FOR UPDATE` nối tiếp | **1 lệnh** `SELECT ... WHERE id IN (A, B) ORDER BY id FOR UPDATE` |
| Ghi 2 dòng sổ cái | 2 lệnh `INSERT` nối tiếp | **1 lệnh** `INSERT` gộp 2 dòng (`createMany`) |
| **Tổng số round-trip** | **4** | **2** |

### 1.3. Có làm mất an toàn dữ liệu không?

**Không.** Hai cơ chế an toàn quan trọng vẫn được giữ nguyên:

- **Vẫn nằm trong một transaction:** nếu có lỗi ở bất kỳ bước nào, toàn bộ giao dịch sẽ được hoàn tác.
- **Vẫn chống deadlock:** `ORDER BY id` bắt PostgreSQL khóa 2 tài khoản theo **cùng một thứ tự** (id nhỏ trước, id lớn sau). Vì vậy, khi A chuyển cho B và B chuyển cho A cùng lúc, hai giao dịch không thể giữ khóa của nhau rồi chờ nhau mãi.

### 1.4. Code đã thay đổi

**a) Thêm 2 hàm vào "cổng" Unit of Work** — `src/modules/money-movement/application/ports/unit-of-work.port.ts`:

```ts
accounts: {
  lockForUpdate(accountId: string): Promise<AccountSnapshot | null>;
  // MỚI: khoá 2 tài khoản trong 1 câu lệnh, theo thứ tự id tăng dần
  lockPairForUpdate(firstId: string, secondId: string):
    Promise<[AccountSnapshot | null, AccountSnapshot | null]>;
  ...
};
transactions: {
  create(input: CreateTransactionEntryInput): Promise<TransactionEntryRecord>;
  // MỚI: ghi nhiều dòng sổ cái trong 1 câu INSERT
  createMany(inputs: CreateTransactionEntryInput[]): Promise<void>;
};
```

**b) Cài đặt bằng PostgreSQL** — `src/modules/money-movement/infrastructure/persistence/prisma-unit-of-work.ts`:

```ts
lockPairForUpdate: async (firstId, secondId) => {
  const rows = await tx.$queryRaw<RawAccountLockRow[]>(Prisma.sql`
    SELECT id, user_id AS "userId", current_balance::text AS "currentBalance", status
    FROM bank_accounts
    WHERE id IN (${firstId}, ${secondId})
    ORDER BY id ASC
    FOR UPDATE
  `);
  const byId = new Map(rows.map((r) => [r.id, r]));
  return [byId.get(firstId) ?? null, byId.get(secondId) ?? null];
},

createMany: async (inputs) => {
  await tx.financialTransaction.createMany({ data: inputs.map(/* ... */) });
},
```

**c) Dùng trong use case chuyển tiền** — `src/modules/money-movement/application/use-cases/transfer-money.use-case.ts`:

```ts
// Trước: 2 câu SELECT ... FOR UPDATE nối tiếp
const firstAccount = await ctx.accounts.lockForUpdate(firstId);
const secondAccount = await ctx.accounts.lockForUpdate(secondId);

// Sau: 1 câu
const [firstAccount, secondAccount] = await ctx.accounts.lockPairForUpdate(firstId, secondId);
```

```ts
// Trước: 2 câu INSERT nối tiếp
await ctx.transactions.create({ /* dòng DEBIT của tài khoản nguồn */ });
await ctx.transactions.create({ /* dòng CREDIT của tài khoản đích */ });

// Sau: 1 câu INSERT gộp 2 dòng
await ctx.transactions.createMany(entries);
```

**Sửa thêm khi gộp nhánh:** bản PR ban đầu khai báo 2 hàm mới là *tuỳ chọn* (`lockPairForUpdate?`, `createMany?`) kèm nhánh dự phòng chạy kiểu cũ, để bộ test giả (`FakeUnitOfWork`) không phải sửa. Hệ quả là unit test luôn chạy nhánh cũ, không kiểm tra code mới. Khi gộp, nhóm đã đổi 2 hàm thành **bắt buộc**, bỏ nhánh dự phòng và cài 2 hàm vào `test/helpers/fakes/fake-unit-of-work.ts` (commit `bc57894`).

---

## 2. Các phương án đã thử

Để chứng minh **mỗi round-trip giảm đi đều có tác dụng**, nhóm đo 3 phương án, mỗi phương án bỏ bớt dần round-trip:

| Phương án | Mô tả | Số round-trip |
| :--- | :--- | :---: |
| **PA 1** | Bản gốc | 4 |
| **PA 2** | Chỉ gộp phần ghi sổ cái (`createMany`) | 3 |
| **PA 3** ✅ | Gộp cả phần khóa (`lockPairForUpdate`) và phần ghi sổ cái (`createMany`) | **2** |

Cả 3 phương án được đo trên **cùng cấu hình** (`DB_POOL_MAX = 15` từ Phần 1, `BCRYPT_ROUNDS = 12`), nên chênh lệch kết quả chỉ đến từ thay đổi code.

---

## 3. Cách đo

- Tạo 40 người dùng, mỗi người có 1 tài khoản với 10.000.000 VND.
- **Kịch bản Hot Account:** 39 người cùng chuyển tiền vào **1 tài khoản duy nhất**.
- **Kịch bản No Contention:** 20 cặp người dùng chuyển tiền cho nhau, không trùng tài khoản.
- Đo ở 4 mức: **10, 25, 50, 100** người dùng cùng lúc.
- Riêng mức 100 người với Hot Account: **chạy 3 lần, lấy giá trị ở giữa (median)** để loại bỏ dao động ngẫu nhiên của máy ảo.

---

## 4. Kết quả

### 4.1. Kết quả chính — Hot Account, 100 người cùng lúc (median của 3 lần chạy)

| Phương án | Số round-trip | 3 lần chạy (RPS) | **RPS (median)** | **p95 (median)** | So với bản gốc |
| :--- | :---: | :---: | :---: | :---: | :---: |
| PA 1 — Bản gốc | 4 | 86,4 · 88,8 · 87,7 | 87,7 | 1.166 ms | — |
| PA 2 — Chỉ gộp ghi sổ | 3 | 92,1 · 95,1 · 93,1 | 93,1 | 1.105 ms | +6,2% RPS · −5,2% p95 |
| **PA 3 — Gộp cả hai** | **2** | 96,9 · 99,4 · 96,9 | **96,9** | **1.057 ms** | **+10,5% RPS · −9,4% p95** |

👉 **Cứ bớt được 1 round-trip, hệ thống lại nhanh hơn một bậc.**

### 4.2. Biểu đồ

![So sánh 3 phương án tối ưu chuyển tiền](../images/chart_part2_transfer_tuning.png)

*Hình 1. **Bên trái:** số giao dịch Hot Account xử lý được mỗi giây ở từng mức người dùng; đường xanh lá (PA 3) nằm cao nhất ở mức 50 và 100. **Bên phải:** cột thể hiện RPS (cao = tốt), đường cam thể hiện p95 (thấp = tốt) tại mức 100 người. Từ PA 1 sang PA 3, cột tăng dần còn đường cam đi xuống.*

### 4.3. Chi tiết Hot Account ở từng mức tải (RPS / p95)

| Số người cùng lúc | PA 1 (4 RT) | PA 2 (3 RT) | PA 3 (2 RT) | PA 3 so với PA 1 |
| :---: | :---: | :---: | :---: | :---: |
| 10 | 72,8 / 783 ms | 83,4 / 811 ms | **84,0 / 549 ms** | +15,4% RPS · −29,8% p95 |
| 25 | 77,4 / 353 ms | **86,0 / 306 ms** | 84,8 / 320 ms | +9,6% RPS · −9,3% p95 |
| 50 | 83,6 / 620 ms | 92,2 / 555 ms | **95,6 / 530 ms** | +14,4% RPS · −14,5% p95 |
| 100 | 86,9 / 1.197 ms | 92,0 / 1.131 ms | **93,6 / 1.110 ms** | +7,7% RPS · −7,3% p95 |

### 4.4. Chi tiết No Contention ở từng mức tải (RPS / p95)

| Số người cùng lúc | PA 1 (4 RT) | PA 2 (3 RT) | PA 3 (2 RT) |
| :---: | :---: | :---: | :---: |
| 10 | **99,1 / 269 ms** | 89,7 / 279 ms | 89,2 / 290 ms |
| 25 | 137,5 / 212 ms | 137,1 / 204 ms | **140,4 / 200 ms** |
| 50 | **159,7** / 331 ms | 150,9 / 344 ms | 159,0 / **329 ms** |
| 100 | 167,9 / 606 ms | 159,2 / 652 ms | **171,7 / 596 ms** |

---

## 5. Đọc hiểu kết quả

**1. Hot Account cải thiện rõ ở mọi mức tải.**
Ở cả 4 mức, PA 3 đều tốt hơn bản gốc từ 7,7% đến 15,4% về RPS. Đây đúng là kịch bản mà nhóm muốn cải thiện: khi nhiều người cùng chờ một khóa, việc mỗi người giữ khóa ngắn hơn giúp cả hàng đi nhanh hơn.

**2. No Contention gần như không đổi. Điều này là bình thường.**
Khi không ai phải chờ ai, việc giữ khóa lâu hay ngắn không ảnh hưởng nhiều, vì không có ai xếp hàng phía sau. Các con số dao động lên xuống vài phần trăm (ví dụ ở mức 10, bản gốc còn nhỉnh hơn), nằm trong mức dao động bình thường của máy ảo. Kết luận: **thay đổi không làm chậm** kịch bản này, và ở tải cao nhất (100 người) PA 3 vẫn tốt nhất.

**3. Vì sao ở mức 25 người PA 2 nhỉnh hơn PA 3?**
Chênh lệch chỉ 1,2 RPS (86,0 so với 84,8), nhỏ hơn mức dao động giữa các lần đo. Ở hai mức tải cao hơn (50 và 100) và ở phép đo lặp 3 lần, PA 3 luôn dẫn đầu.

---

## 6. Kết luận

**Chọn PA 3 (`lockPairForUpdate` + `createMany`)** vì:

1. **Nhanh nhất ở kịch bản khó nhất (Hot Account):** +10,5% RPS, −9,4% độ trễ p95 ở 100 người dùng.
2. **Không đánh đổi an toàn dữ liệu:** vẫn đảm bảo "thành công cả hoặc hủy cả", vẫn chống deadlock, và **0 lỗi** trong toàn bộ các lần đo.
3. **Thay đổi nhỏ, không phá vỡ kiến trúc:** chỉ thêm 2 hàm mới vào cổng Unit of Work; toàn bộ unit test vẫn chạy (sau khi gộp nhánh: 178/178 unit, 46/46 integration, 8/8 e2e).
   - `npm run build`: thành công.
   - `npm test`: **172/172 test đạt**.
   - `npm run test:swagger`: đạt.

---

## 7. Phạm vi áp dụng và hướng mở rộng

- PA 3 đã tối ưu xong luồng chuyển tiền theo cách **an toàn và đơn giản nhất** với kiến trúc hiện tại.
- Một tài khoản đơn lẻ vẫn có giới hạn tự nhiên (khoảng 100 giao dịch/giây trên môi trường này), vì các giao dịch vào cùng một tài khoản bắt buộc phải xử lý **lần lượt** để số dư luôn đúng.
- Nếu sau này có tài khoản cần nhận **hàng nghìn giao dịch mỗi giây** (ví dụ ví tổng của một sàn thương mại điện tử), có thể chia số dư của tài khoản đó ra nhiều tài khoản con (**Sharded Balance**), hoặc đưa việc ghi sổ vào **hàng đợi xử lý bất đồng bộ**.
