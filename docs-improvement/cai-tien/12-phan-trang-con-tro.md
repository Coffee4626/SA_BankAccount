# 12. Phân trang lịch sử giao dịch bằng con trỏ

**Mảng:** tốc độ · **Đợt 4**

**Kết quả:** nhanh hơn `?page=N` ở mọi độ sâu đã đo (20 VU: RPS ×1,4 đến ×5,1), không mất/lặp dòng. Nhưng trang sâu **vẫn chậm dần**: SQL do Prisma sinh ra không nhảy thẳng tới vị trí con trỏ trong index mà đọc rồi lọc bỏ mọi dòng đứng trước ([đo tải](#đo-tải)).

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
| Cách lấy trang sau | Con trỏ = id dòng cuối trang trước | Vị trí không lệch khi có dòng mới. Mục tiêu đi thẳng theo index `(account_id, created_at DESC, id DESC)`: **chưa đạt** ([đo tải](#đo-tải)) |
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

## Đo tải

Đo 1 tài khoản 100.000 giao dịch (cả bảng 502.008 dòng), trang 20 dòng. 5s làm nóng, 20s đo, nghỉ 0,1s, 3 lần, lấy trung vị; 0% lỗi. Cả 3 cách trả đúng cùng 20 dòng ở mọi độ sâu; đi hết 2.000 dòng bằng con trỏ đúng thứ tự, không mất/lặp.

![Hình 1](../images/hinh-phan-trang.png)

**Hình 1: Phân trang trước và sau, theo độ sâu của trang.** (a) Request mỗi giây ở 20 VU. (b) p95 ở 20 VU, thang log. (c) Thời gian 1 câu SQL lấy trang: con trỏ hiện tại vẫn tăng theo độ sâu, câu so sánh bộ (chưa có trong code) thì không.

20 VU:

| Số dòng đứng trước trang | RPS trước | RPS con trỏ | p95 trước (ms) | p95 con trỏ (ms) |
| ---: | ---: | ---: | ---: | ---: |
| 20 | 130,7 | 184,8 (×1,4) | 98 | 12 |
| 10.000 | 92,1 | 174,2 (×1,9) | 158 | 23 |
| 50.000 | 40,4 | 101,9 (×2,5) | 448 | 147 |
| 99.960 | 11,0 | 56,1 (×5,1) | 2.137 | 311 |

1 VU, p50 (ms):

| Số dòng đứng trước trang | 20 | 10.000 | 50.000 | 99.960 |
| :--- | ---: | ---: | ---: | ---: |
| Trước (`?page=N`) | 15,3 | 15,5 | 36,3 | 133,0 |
| Con trỏ | 4,9 | 8,1 | 19,9 | 34,4 |

`?page=N` trên bản sau cho số như bản trước (lệch p50 1 VU dưới 0,2 ms): client cũ không chậm đi, không nhanh lên.

### Vì sao con trỏ vẫn chậm dần

`EXPLAIN ANALYZE` câu SQL thật ([explain.txt](../ket-qua/dot-4-phan-trang/explain.txt)): Prisma viết điều kiện con trỏ thành `(created_at = (SELECT ...) AND id <= (SELECT ...)) OR created_at < (SELECT ...)`. PostgreSQL không dùng được `OR` này làm điều kiện index, chỉ dùng `account_id`, rồi lọc từng dòng (`Rows Removed by Filter`).

| Số dòng đứng trước trang | 20 | 10.000 | 50.000 | 99.960 |
| :--- | ---: | ---: | ---: | ---: |
| SQL con trỏ hiện tại (ms) | 0,38 | 6,99 | 17,77 | 33,69 |
| Dòng đọc rồi bỏ | 19 | 9.999 | 49.999 | 99.959 |
| Tham chiếu: `(created_at, id) < (..)` (ms) | 0,12 | 0,17 | 0,21 | 0,16 |

Phần được lợi hiện nay đến từ việc bỏ `COUNT(*)` (~20 ms mỗi request với 100.000 dòng) và, ở trang sâu, tránh câu `OFFSET` (153 ms ở độ sâu 99.960, PostgreSQL chuyển sang sắp xếp ra đĩa). Dòng "tham chiếu" là câu viết tay chỉ để so sánh: **chưa có trong code, chưa đo tải**.

## Giới hạn

- Thời gian của con trỏ vẫn tăng theo độ sâu. Muốn không đổi phải thay `cursor` của Prisma bằng so sánh bộ `(created_at, id)` trong SQL (`$queryRaw`).
- Đo 1 session, dữ liệu sinh bằng SQL, nằm sẵn trong bộ nhớ đệm; không đo CPU PostgreSQL.
- Trang đầu không có con trỏ vẫn đếm `COUNT(*)` để giữ `total` cho client cũ.
