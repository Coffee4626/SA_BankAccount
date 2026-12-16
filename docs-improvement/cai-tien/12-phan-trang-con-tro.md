# 12. Phân trang lịch sử giao dịch bằng con trỏ

**Mảng:** tốc độ · **Đợt 4** · commit `4a74978`, `f7856fc`

**Kết quả:** trang sau đi thẳng theo index, không `OFFSET`, không `COUNT(*)`; không mất/lặp dòng. Chưa đo tải: dữ liệu đo chỉ có vài dòng lịch sử mỗi tài khoản.

## Vấn đề

`GET /accounts/:id/transactions?page=N&limit=20` chạy 2 câu:

```sql
SELECT count(*) FROM financial_transactions WHERE account_id = $1 ...;            -- đếm cả lịch sử
SELECT ... ORDER BY created_at DESC, id DESC OFFSET (N-1)*20 LIMIT 20;            -- đọc rồi bỏ (N-1)*20 dòng
```

Lịch sử càng dài càng chậm: trang 500 phải đọc bỏ 9.980 dòng, mỗi trang đều đếm lại toàn bộ.

## Thiết kế

| Câu hỏi | Chọn | Vì sao |
| :--- | :--- | :--- |
| Cách lấy trang sau | Con trỏ = id dòng cuối trang trước | Đi thẳng theo index `(account_id, created_at DESC, id DESC)` đã có, không `OFFSET` |
| Tổng số dòng | Không đếm khi có con trỏ | Bỏ `COUNT(*)` |
| Dạng con trỏ | base64url của id | Client coi là chuỗi mờ, server đổi cách mã hoá được |
| So `created_at` | Trong PostgreSQL (Prisma `cursor`), không đưa thời gian ra JS | `timestamptz` chính xác micro giây, JS `Date` chỉ tới mili giây → so ở JS sẽ mất/lặp dòng |
| 2 dòng cùng `created_at` | Phân xử bằng `id` | Thứ tự toàn phần, không mất dòng |
| Tương thích | Không gửi `cursor` → như cũ, thêm `nextCursor` | Client cũ không phải sửa, chuyển dần được |
| Con trỏ sai | `400 INVALID_CURSOR` | Sai định dạng hoặc không thuộc tài khoản đang xem |

API:

| Request | `pagination` trả về |
| :--- | :--- |
| `?page=1&limit=20` | `{ page, limit, total, totalPages, nextCursor }` |
| `?limit=20&cursor=<nextCursor>` | `{ limit, nextCursor }`; `nextCursor: null` là hết |

## Code thay đổi

`prisma-transaction-query.ts`:

```ts
const take = filter.limit + 1;                     // lấy dư 1 dòng để biết còn trang sau
if (filter.afterId) {
  const [cursorRow, records] = await Promise.all([
    prisma.financialTransaction.findFirst({ where: { id: filter.afterId, accountId: filter.accountId }, select: { id: true } }),
    prisma.financialTransaction.findMany({ where, orderBy, cursor: { id: filter.afterId }, skip: 1, take }),
  ]);
  if (!cursorRow) return null;                     // → 400 INVALID_CURSOR
  rows = records;
} else {
  [total, rows] = await Promise.all([count(where), findMany({ where, orderBy, skip: (page - 1) * limit, take })]);
}
const hasMore = rows.length > filter.limit;
```

Use case mã hoá/giải mã con trỏ. Interceptor thêm `CursorPaginated` (chỉ `limit`, `nextCursor`). Swagger: thêm query `cursor`, `pagination.nextCursor`, lỗi `400`.

## Kiểm tra

| Test | Kiểm gì |
| :--- | :--- |
| Unit | Mã hoá ↔ giải mã; có con trỏ → `page`, `total` null; con trỏ sai định dạng → lỗi trước khi truy vấn DB |
| Integration (PostgreSQL thật) | Đi hết lịch sử bằng con trỏ = đúng thứ tự trang thường. 3 dòng cùng `created_at` tới micro giây: không mất, không lặp. Lọc `type` cùng con trỏ. Con trỏ của tài khoản khác → `INVALID_CURSOR` |
| E2E | Qua HTTP: các trang con trỏ ghép lại bằng trang thường; `cursor=bad.cursor` → `400 VALIDATION_ERROR`; id lạ → `400 INVALID_CURSOR` |
| Swagger contract | Có query `cursor`, `pagination.nextCursor` bắt buộc |

## Giới hạn

- Chưa đo riêng: fixture đo tải chỉ có vài dòng lịch sử mỗi tài khoản, chưa thấy khác biệt. Lợi ích chỉ rõ khi lịch sử dài (hàng chục nghìn dòng).
- Trang đầu không có con trỏ vẫn đếm `COUNT(*)` để giữ `total` cho client cũ.
