# 03. Chuyển tiền: gộp câu khoá và câu ghi sổ cái

**Mảng:** tốc độ · **Đợt 1** · commit `faf04b4`, `7ddb968`

**Kết quả:** 1 VU p95 26,6 → 20,2 ms (−24%) ([02 §2.1](../02-ket-qua-do.md#21-từng-chức-năng)). Chuyển vào 1 tài khoản: p95 ở 20 VU −36%, đỉnh +12% ([02 §2.4](../02-ket-qua-do.md#24-p95-chuyển-tiền-ở-20-vu-có-phải-do-pool)). Đợt 3 gộp tiếp còn 1 câu ([09](09-nhat-ky-kiem-toan.md)).

> Notebook: [sa-bankaccount-scaling-benchmark.ipynb](../notebooks/sa-bankaccount-scaling-benchmark.ipynb).
>
> Các bảng dưới là lần đo ban đầu để chọn phương án, setting riêng (40 user × 10 triệu VND, vài trăm request mỗi mức, `UV_THREADPOOL_SIZE=16`, `DB_POOL_MAX=15`, bcrypt 12). Số so sánh chính thức: [02 §2](../02-ket-qua-do.md#2-đợt-1-và-đợt-2).

## Vấn đề

Chuyển tiền khoá 2 tài khoản (`SELECT ... FOR UPDATE`) rồi mới ghi. Đợt này sửa 2 bước:

| Bước | Gốc | Sau |
| :--- | :--- | :--- |
| Khoá 2 tài khoản | 2 câu `SELECT ... FOR UPDATE` | 1 câu `WHERE id IN (A, B) ORDER BY id FOR UPDATE` |
| Ghi 2 dòng sổ cái | 2 câu `INSERT` | 1 câu `INSERT` 2 dòng |
| **Số câu ở 2 bước này** | **4** | **2** |

Mỗi câu là một lượt đi–về DB. Giữ khoá càng lâu, các lệnh chuyển vào cùng tài khoản càng phải chờ lâu.

> **Lưu ý: 4 → 2 chỉ tính 2 bước được sửa.** Trong lúc giữ khoá còn các câu đợt này chưa đụng tới: tìm `Idempotency-Key`, 2 câu `UPDATE` số dư, `INSERT` lệnh chuyển, `COMMIT`. Đếm đủ số lượt gửi/nhận sau khi đã giữ khoá đầu tiên:
>
> | Câu | Gốc | Đợt 1 → hết đợt 2 | Đợt 3 bản đầu | Đợt 3 gộp 1 câu |
> | :--- | :---: | :---: | :---: | :---: |
> | Khoá tài khoản thứ 2 | 1 | 0 | 0 | 0 |
> | Tìm `Idempotency-Key` | 1 | 1 | 1 | 1 |
> | `UPDATE` số dư nguồn, đích | 2 | 2 | 2 | gộp |
> | `INSERT` lệnh chuyển | 1 | 1 | 1 | gộp |
> | `INSERT` 2 dòng sổ cái | 2 | 1 | 1 | gộp |
> | `INSERT` nhật ký | | | 1 | gộp |
> | Câu gộp (CTE) | | | | 1 |
> | `COMMIT` | 1 | 1 | 1 | 1 |
> | **Tổng** | **8** | **6** | **7** | **3** |
>
> Đợt 1 bớt 2/8 lượt nên đỉnh chỉ tăng 10–15%. Đợt 3 gộp phần còn lại, 6 → 3 lượt, nên transfer đỉnh tăng 68% ([09](09-nhat-ky-kiem-toan.md#chi-phí)).

Vẫn an toàn: vẫn trong một transaction; `ORDER BY id` giữ thứ tự khoá cố định (id nhỏ trước) → A→B và B→A cùng lúc không deadlock.

## Code thay đổi

**Cổng Unit of Work**: `application/ports/unit-of-work.port.ts`:

```ts
accounts: {
  lockForUpdate(accountId: string): Promise<AccountSnapshot | null>;
  lockPairForUpdate(firstId: string, secondId: string):          // MỚI
    Promise<[AccountSnapshot | null, AccountSnapshot | null]>;
};
transactions: {
  create(input: CreateTransactionEntryInput): Promise<TransactionEntryRecord>;
  createMany(inputs: CreateTransactionEntryInput[]): Promise<void>; // MỚI
};
```

**Cài bằng Prisma**: `infrastructure/persistence/prisma-unit-of-work.ts`:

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

**Use case**: `application/use-cases/transfer-money.use-case.ts`:

```ts
// Trước
const firstAccount = await ctx.accounts.lockForUpdate(firstId);
const secondAccount = await ctx.accounts.lockForUpdate(secondId);
...
await ctx.transactions.create({ /* DEBIT tài khoản nguồn */ });
await ctx.transactions.create({ /* CREDIT tài khoản đích */ });

// Sau
const [firstAccount, secondAccount] = await ctx.accounts.lockPairForUpdate(firstId, secondId);
...
await ctx.transactions.createMany(entries);
```

**Hoàn thiện** (`7ddb968`): bản đầu để 2 hàm là tuỳ chọn (`?`) kèm nhánh chạy kiểu cũ → unit test luôn chạy nhánh cũ. Đã bắt buộc 2 hàm, bỏ nhánh cũ, cài vào `test/helpers/fakes/fake-unit-of-work.ts`.

**Sau đợt 3** (`d28ec49`): gộp tiếp. 2 câu cập nhật số dư, lệnh chuyển, 2 dòng sổ cái và nhật ký kiểm toán ghi trong **1 câu** (`ctx.ledger.recordTransfer`), thay cho `updateBalance` ×2, `transfers.create`, `createMany`. Xem [09](09-nhat-ky-kiem-toan.md).

## Đo

3 phương án: PA 1 gốc (4 câu), PA 2 chỉ gộp `INSERT` (3 câu), PA 3 gộp cả hai (2 câu).

Kịch bản: **Hot Account**, 39 người cùng chuyển vào 1 tài khoản; **No Contention**, 20 cặp riêng.

Hot Account, 100 người, trung vị 3 lần:

| PA | Câu SQL | 3 lần (RPS) | RPS | p95 | So với gốc |
| :--- | :---: | :---: | :---: | :---: | :---: |
| 1 (gốc) | 4 | 86,4 · 88,8 · 87,7 | 87,7 | 1.166 ms | |
| 2 | 3 | 92,1 · 95,1 · 93,1 | 93,1 | 1.105 ms | +6,2% · −5,2% |
| **3** | **2** | 96,9 · 99,4 · 96,9 | **96,9** | **1.057 ms** | **+10,5% · −9,4%** |

Hot Account theo mức tải (RPS / p95 ms):

| Người | PA 1 | PA 2 | PA 3 | PA 3 so với PA 1 |
| :---: | :---: | :---: | :---: | :---: |
| 10 | 72,8 / 783 | 83,4 / 811 | **84,0 / 549** | +15,4% · −29,8% |
| 25 | 77,4 / 353 | **86,0 / 306** | 84,8 / 320 | +9,6% · −9,3% |
| 50 | 83,6 / 620 | 92,2 / 555 | **95,6 / 530** | +14,4% · −14,5% |
| 100 | 86,9 / 1.197 | 92,0 / 1.131 | **93,6 / 1.110** | +7,7% · −7,3% |

No Contention (RPS / p95 ms):

| Người | PA 1 | PA 2 | PA 3 |
| :---: | :---: | :---: | :---: |
| 10 | **99,1 / 269** | 89,7 / 279 | 89,2 / 290 |
| 25 | 137,5 / 212 | 137,1 / 204 | **140,4 / 200** |
| 50 | **159,7** / 331 | 150,9 / 344 | 159,0 / **329** |
| 100 | 167,9 / 606 | 159,2 / 652 | **171,7 / 596** |

![Hình 1](../images/chart_part2_transfer_tuning.png)

**Hình 1: Ba phương án chuyển tiền (lần đo chọn phương án).** Phương án 3 (2 câu khi giữ khoá) tốt nhất khi nhiều người chuyển vào cùng một tài khoản.

## Đọc kết quả

- **Hot Account:** PA 3 nhanh hơn gốc 7,7–15,4% RPS ở mọi mức. Đúng chỗ cần cải thiện: nhiều người chờ cùng một khoá.
- **No Contention:** gần như không đổi. Không ai chờ khoá thì giữ khoá ngắn hay dài không quan trọng.
- Mức 25: PA 2 nhỉnh hơn PA 3 1,2 RPS, trong sai số đo.
- Một tài khoản vẫn có trần tự nhiên (~100 giao dịch/giây ở môi trường này) vì các lệnh vào cùng tài khoản phải chạy lần lượt.

**Chọn PA 3.**
