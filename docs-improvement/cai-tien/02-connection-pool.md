# 02. Pool kết nối PostgreSQL: 10 → 15

**Mảng:** tốc độ · **Đợt 1** · commit `fe7ac2d`

**Kết quả:** đỉnh list và transfer không đổi (±5%): API kín 1 lõi CPU trước khi hết kết nối. Pool 10 và 15 đo lại như nhau ([02 §2.4](../02-ket-qua-do.md#24-p95-chuyển-tiền-ở-20-vu-có-phải-do-pool)). Tác dụng của pool thấy ở tải vừa trong lần đo ban đầu bên dưới.

> Notebook: [sa-bankaccount-scaling-benchmark.ipynb](../notebooks/sa-bankaccount-scaling-benchmark.ipynb).
>
> Các bảng dưới là lần đo ban đầu để chọn tham số, setting riêng (40 user × 10 triệu VND, 100–400 request mỗi mức, `UV_THREADPOOL_SIZE=16`). Số so sánh chính thức: [02 §2](../02-ket-qua-do.md#2-đợt-1-và-đợt-2).

## Vấn đề

`PrismaPg` không truyền `max` → `pg-pool` dùng mặc định **10 kết nối**. Quá 10 request cùng lúc thì phải xếp hàng chờ kết nối, dù CPU và DB còn dư.

```bash
node -e "const { Pool } = require('pg'); console.log(new Pool().options.max)"   # 10
```

## Code thay đổi

`src/infrastructure/prisma/prisma.service.ts`:

```ts
// Trước
const adapter = new PrismaPg({ connectionString });

// Sau
const adapter = new PrismaPg({
  connectionString,
  max: Number(process.env.DB_POOL_MAX ?? 15),
});
```

Không đặt gì → 15. Muốn đổi: `DB_POOL_MAX=20`.

## Vì sao 15

**Ước lượng:** công thức PostgreSQL `(lõi × 2) + đĩa = 4 × 2 + 1 = 9`. Kết nối không bận SQL 100% thời gian (còn xử lý phía Node.js, ~60–65%) → `9 / 0,6 ≈ 14–15`.

**Giới hạn khi chạy nhiều instance:** `max_connections = 100`, trừ 3 cho superuser → `số instance × DB_POOL_MAX ≤ 97`. Pool 15 chạy được 6 instance; pool 30 chỉ được 3.

**Đo** (`GET /accounts` và `transfer` 20 cặp, concurrency 10/25/50/100):

RPS / p95 (ms) của `GET /accounts`:

| Concurrency | max 10 | max 30 | max 20 | max 15 |
| :---: | :---: | :---: | :---: | :---: |
| 10 | **338,9** / **108,6** | 311,4 / 133,2 | 291,4 / 132,6 | 321,9 / 125,0 |
| 25 | 502,6 / 42,5 | **626,2** / 38,9 | 576,8 / 45,6 | 598,9 / **35,9** |
| 50 | **597,8** / 70,4 | 579,4 / 72,7 | 582,4 / **68,7** | 567,0 / 74,4 |
| 100 | **654,1** / 77,2 | 650,9 / 81,4 | 634,7 / **76,5** | 642,5 / 84,6 |

RPS / p95 (ms) của `transfer`:

| Concurrency | max 10 | max 30 | max 20 | max 15 |
| :---: | :---: | :---: | :---: | :---: |
| 10 | 156,3 / 95,1 | **163,7** / **89,9** | 158,5 / 100,2 | 158,1 / 95,2 |
| 25 | 179,8 / 153,0 | 194,6 / 137,5 | **195,8** / **135,6** | 192,1 / 136,1 |
| 50 | **216,1** / **241,3** | 208,3 / 258,0 | 206,3 / 287,6 | 214,5 / 243,0 |
| 100 | **223,1** / 471,7 | 213,9 / 468,5 | 218,9 / 464,7 | 219,9 / **458,0** |

Thay đổi khi 10 → 15:

| Concurrency | `GET /accounts` RPS | p95 | `transfer` RPS | p95 |
| :---: | :---: | :---: | :---: | :---: |
| 10 | −5,0% | +15,1% | +1,2% | +0,1% |
| **25** | **+19,2%** | **−15,5%** | **+6,8%** | **−11,0%** |
| 50 | −5,2% | +5,7% | −0,7% | +0,7% |
| 100 | −1,8% | +9,6% | −1,4% | −2,9% |

Dò kỹ vùng 11–17 (`transfer`, concurrency 100, 2 lượt độc lập × 3 lần, trung vị):

| `DB_POOL_MAX` | Lượt A RPS / p95 | Lượt B RPS / p95 | TB RPS | TB p95 |
| :---: | :---: | :---: | :---: | :---: |
| 11 | 222,3 / 465,6 | **223,5** / 450,6 | **222,9** | 458,1 |
| 12 | 222,3 / 468,2 | 201,1 / 512,1 | 211,7 | 490,2 |
| 13 | 218,4 / 505,6 | 215,7 / 473,3 | 217,1 | 489,5 |
| 14 | 222,0 / 461,0 | 211,8 / 477,4 | 216,9 | 469,2 |
| **15** | **223,8** / **454,2** | 219,2 / 458,8 | 221,5 | **456,5** |
| 16 | 220,5 / 458,1 | 213,6 / 478,5 | 217,1 | 468,3 |
| 17 | 216,1 / 471,7 | 220,0 / **449,4** | 218,1 | 460,6 |

![Hình 1](../images/chart_part1_pool_tuning.png)

**Hình 1: Khảo sát `DB_POOL_MAX` (lần đo chọn tham số).** Pool 10 là nút thắt ở tải vừa; ở tải cao các mức chênh dưới 5%.

## Đọc kết quả

- **Tải vừa (25):** pool 10 là nút thắt. Lên 15: `GET /accounts` +19,2% RPS, p95 `transfer` −11%.
- **Tải cao (50–100):** các mức chênh < 5%. Nút thắt chuyển sang CPU (API, DB, k6 chung 4 lõi).
- **Pool 30:** `transfer` chậm nhất ở tải cao. Nhiều kết nối ghi → PostgreSQL chuyển ngữ cảnh và tranh khoá nhiều hơn.
- **Vùng 11–17:** cùng một giá trị lệch tới ~10% giữa 2 lượt, lớn hơn chênh lệch giữa các giá trị. Lần chạy đầu mỗi bộ luôn thấp hơn (chưa làm nóng).

**Chốt 15:** p95 trung bình thấp nhất; RPS chỉ kém mức cao nhất 0,6%; khớp ước lượng; còn chạy được 6 instance.

## Đo lại trên setting Phase 1

Sau đợt 1, p95 chuyển tiền ở 20 người dùng tăng, nên nhóm đo lại riêng pool 10 và 15 trên setting Phase 1 (Hình 2). Hai giá trị cho số gần như nhau; mức tăng trước đó là dao động giữa các lần chạy.

![Hình 2](../images/hinh-pool-10-15.png)

**Hình 2: Pool 10 so với pool 15 (lần đo 2).** Bản cải tiến tốt hơn bản gốc ở cả hai giá trị pool ([02 §2.4](../02-ket-qua-do.md#24-p95-chuyển-tiền-ở-20-vu-có-phải-do-pool)).

## Giới hạn

- ~~`DB_POOL_MAX` chưa được kiểm tra~~ → đã thêm vào `env.schema.ts` ở đợt 2 ([06](06-header-va-body.md)).
- Quá 6 instance: cần PgBouncer. Đợt 4: giới hạn tính theo tiến trình, `API_WORKERS × DB_POOL_MAX ≤ 97`, kiểm lúc khởi động ([11](11-nhieu-tien-trinh-redis.md)).
