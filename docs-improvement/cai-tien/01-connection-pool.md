# Báo cáo Tối ưu Hiệu năng — Phần 1: Cấu hình Connection Pool PostgreSQL

| Thông tin | Nội dung |
| :--- | :--- |
| **Dự án** | SA_BankAccount — Hệ thống quản lý tài khoản & giao dịch ngân hàng |
| **Hạng mục** | Tối ưu kích thước Connection Pool (`DB_POOL_MAX`) |
| **File thay đổi** | `src/infrastructure/prisma/prisma.service.ts` |
| **Nhánh** | `perf/db-pool-scaling` |
| **Môi trường đo** | Kaggle Notebook (CPU VM ~4 vCPU), Node.js 24, PostgreSQL 15 cài cục bộ |
| **Kết quả** | Chốt `DB_POOL_MAX = 15` (mặc định cũ của thư viện là `10`) |
| **Người làm** | Wind-ltt06 — PR #1 |

> **Lưu ý khi đọc số liệu trong file này.** Đây là phép đo riêng của Wind-ltt06 khi làm PR, dùng cách đo khác với bộ đo chung của nhóm
> (40 user × 10 triệu VND, mỗi mức tải chỉ chạy 100–400 request trong vài giây, `UV_THREADPOOL_SIZE = 16`). Vì vậy số ở đây chỉ dùng để thấy xu hướng khi chọn tham số.
> Số so sánh chính thức giữa bản gốc và bản cải tiến nằm ở [02-ket-qua-do.md](../02-ket-qua-do.md), đo bằng [bộ đo chung](../01-cach-do.md).

---

## 1. Tóm tắt

Ứng dụng ban đầu không cấu hình kích thước connection pool, nên dùng giá trị mặc định `max = 10` của thư viện `pg-pool`. Nhóm đã đưa tham số này ra biến môi trường `DB_POOL_MAX` và tiến hành thực nghiệm theo 3 bước: **khảo sát diện rộng** (`10 → 30 → 20 → 15`), sau đó **Grid Search** chi tiết vùng `[11 .. 17]` với 3 lần lặp lấy trung vị (median), lặp lại 2 lượt độc lập.

Kết quả chính:

- Ở mức tải trung bình (`25` request đồng thời), pool mặc định `10` là điểm nghẽn rõ rệt. Khi nâng lên `15`, throughput của `GET /accounts` tăng **+19,2%** và độ trễ p95 của `Transfer` giảm **11,0%**.
- Ở mức tải cao (`50 – 100`), các cấu hình `10 / 15 / 20 / 30` chênh lệch nhau dưới ~5%, cho thấy điểm nghẽn đã chuyển sang **CPU** chứ không còn nằm ở pool. Riêng `max = 30` cho throughput ghi thấp nhất do PostgreSQL phải chuyển ngữ cảnh giữa nhiều tiến trình.
- Trong vùng `[11 .. 17]`, `DB_POOL_MAX = 15` có **độ trễ p95 trung bình thấp nhất** qua 2 lượt đo và throughput gần như tương đương mức cao nhất (chênh 0,6%). Kết quả này khớp với ước lượng lý thuyết (~14–15).

---

## 2. Bối cảnh và vấn đề

Trong `PrismaService`, adapter PostgreSQL được khởi tạo như sau:

```ts
const adapter = new PrismaPg({ connectionString });
```

Vì không truyền tham số `max`, thư viện `pg-pool` tự dùng giá trị mặc định **10 kết nối**. Có thể kiểm chứng trực tiếp:

```bash
node -e "const { Pool } = require('pg'); console.log(new Pool().options.max)"
# => 10
```

Hệ quả: tại mỗi thời điểm, tối đa 10 truy vấn được gửi xuống PostgreSQL. Khi số request đồng thời vượt quá 10, các request còn lại phải xếp hàng chờ kết nối ở tầng Node.js, dù CPU và database có thể vẫn còn dư năng lực xử lý.

Câu hỏi đặt ra: **kích thước pool bao nhiêu là phù hợp?** Pool quá nhỏ làm request phải chờ kết nối, còn pool quá lớn lại khiến PostgreSQL (mỗi kết nối là một tiến trình hệ điều hành riêng) tốn RAM, phải chuyển ngữ cảnh liên tục và tranh chấp I/O nhiều hơn.

---

## 3. Cơ sở lý thuyết

**3.1. Công thức tham khảo của PostgreSQL / HikariCP**

$$
\text{connections} = (N_{\text{core}} \times 2) + N_{\text{disk}} = (4 \times 2) + 1 = 9
$$

Công thức này giả định mỗi kết nối được dùng liên tục để thực thi SQL.

**3.2. Điều chỉnh theo đặc thù ứng dụng (Định luật Little)**

Trong NestJS + Prisma, khi giữ kết nối (đặc biệt bên trong `$transaction`), một phần thời gian là xử lý logic phía Node.js (validate DTO, tính toán `Money`, tuần tự hóa JSON…). Gọi $U_{\text{db}}$ là tỉ lệ thời gian kết nối thực sự thực thi SQL:

$$
P_{\text{opt}} \approx \frac{(N_{\text{core}} \times 2) + N_{\text{disk}}}{U_{\text{db}}} \approx \frac{9}{0{,}6 \text{ – } 0{,}65} \approx 14 \text{ – } 15
$$

**3.3. Ràng buộc khi mở rộng theo chiều ngang**

PostgreSQL mặc định cho phép `max_connections = 100`, trong đó 3 kết nối dành riêng cho superuser. Với $K$ instance ứng dụng:

$$
K \times \text{DB\_POOL\_MAX} \le 97
$$

Như vậy, mức `15` cho phép chạy tối đa **6 instance** ($6 \times 15 = 90$); mức `30` chỉ cho phép 3 instance.

---

## 4. Phương pháp thực nghiệm

| Hạng mục | Mô tả |
| :--- | :--- |
| Dữ liệu mẫu | 40 người dùng, mỗi người 1 tài khoản `PAYMENT` có số dư 10.000.000 VND |
| Kịch bản 1 | `GET /api/v1/accounts` — đọc danh sách tài khoản (có xác thực JWT) |
| Kịch bản 2 | `POST /api/v1/transfers` (No Contention) — chuyển tiền giữa 20 cặp tài khoản độc lập |
| Mức tải | Concurrency = `10, 25, 50, 100`; số request = `max(100, conc × 4)` |
| Chỉ số | Throughput (RPS), độ trễ `avg / p50 / p95 / p99` (ms), số lỗi |
| Grid Search | Mỗi giá trị: warm-up 40 request → chạy 3 lần × 400 request `Transfer` tại `conc = 100` → lấy **median** |
| Cấu hình cố định | `BCRYPT_ROUNDS = 12`, `UV_THREADPOOL_SIZE = 16`; server được khởi động lại trước mỗi cấu hình |

Tất cả các lượt đo đều có **`err = 0`**.

---

## 5. Kết quả

### 5.1. Bước 1 & 2 — Khảo sát diện rộng (`10 → 30 → 20 → 15`)

**Bảng 1. `GET /accounts` — Throughput (RPS) / p95 (ms)**

| Concurrency | `max = 10` (mặc định) | `max = 30` | `max = 20` | `max = 15` |
| :---: | :---: | :---: | :---: | :---: |
| 10 | **338,9** / **108,6** | 311,4 / 133,2 | 291,4 / 132,6 | 321,9 / 125,0 |
| 25 | 502,6 / 42,5 | **626,2** / 38,9 | 576,8 / 45,6 | 598,9 / **35,9** |
| 50 | **597,8** / 70,4 | 579,4 / 72,7 | 582,4 / **68,7** | 567,0 / 74,4 |
| 100 | **654,1** / 77,2 | 650,9 / 81,4 | 634,7 / **76,5** | 642,5 / 84,6 |

**Bảng 2. `Transfer (No Contention)` — Throughput (RPS) / p95 (ms)**

| Concurrency | `max = 10` (mặc định) | `max = 30` | `max = 20` | `max = 15` |
| :---: | :---: | :---: | :---: | :---: |
| 10 | 156,3 / 95,1 | **163,7** / **89,9** | 158,5 / 100,2 | 158,1 / 95,2 |
| 25 | 179,8 / 153,0 | 194,6 / 137,5 | **195,8** / **135,6** | 192,1 / 136,1 |
| 50 | **216,1** / **241,3** | 208,3 / 258,0 | 206,3 / 287,6 | 214,5 / 243,0 |
| 100 | **223,1** / 471,7 | 213,9 / 468,5 | 218,9 / 464,7 | 219,9 / **458,0** |


**Bảng 3. So sánh `max = 10` → `max = 15` theo từng mức tải**

| Concurrency | `GET /accounts` RPS | `GET /accounts` p95 | `Transfer` RPS | `Transfer` p95 |
| :---: | :---: | :---: | :---: | :---: |
| 10 | −5,0% | +15,1% | +1,2% | +0,1% |
| **25** | **+19,2%** | **−15,5%** | **+6,8%** | **−11,0%** |
| 50 | −5,2% | +5,7% | −0,7% | +0,7% |
| 100 | −1,8% | +9,6% | −1,4% | **−2,9%** |

### 5.2. Bước 3 — Grid Search vùng `[11 .. 17]` (`Transfer`, `conc = 100`)

Bước 3 được thực hiện **2 lượt độc lập** để đánh giá độ ổn định của kết quả.

**Bảng 4. Median RPS và median p95 qua 2 lượt đo**

| `DB_POOL_MAX` | Lượt A — RPS | Lượt A — p95 | Lượt B — RPS | Lượt B — p95 | **TB RPS** | **TB p95** |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| 11 | 222,3 | 465,6 | **223,5** | 450,6 | **222,9** | 458,1 |
| 12 | 222,3 | 468,2 | 201,1 | 512,1 | 211,7 | 490,2 |
| 13 | 218,4 | 505,6 | 215,7 | 473,3 | 217,1 | 489,5 |
| 14 | 222,0 | 461,0 | 211,8 | 477,4 | 216,9 | 469,2 |
| **15** | **223,8** | **454,2** | 219,2 | 458,8 | 221,5 | **456,5** |
| 16 | 220,5 | 458,1 | 213,6 | 478,5 | 217,1 | 468,3 |
| 17 | 216,1 | 471,7 | 220,0 | **449,4** | 218,1 | 460,6 |

**Bảng 5. Giá trị 3 lần chạy của lượt B (minh họa độ dao động)**

| `DB_POOL_MAX` | Lần 1 | Lần 2 | Lần 3 | Median |
| :---: | :---: | :---: | :---: | :---: |
| 11 | 193,6 | 223,5 | 228,1 | 223,5 |
| 12 | 192,5 | 201,1 | 219,8 | 201,1 |
| 13 | 195,4 | 226,7 | 215,7 | 215,7 |
| 14 | 194,0 | 211,8 | 221,1 | 211,8 |
| 15 | 196,7 | 219,2 | 230,6 | 219,2 |
| 16 | 191,5 | 213,6 | 214,7 | 213,6 |
| 17 | 198,7 | 220,0 | 232,6 | 220,0 |

### 5.3. Biểu đồ

![Biểu đồ khảo sát diện rộng và Grid Search DB_POOL_MAX](../images/chart_part1_pool_tuning.png)

*Hình 1. Trái: throughput `Transfer (No Contention)` của các cấu hình `10 / 30 / 20 / 15` qua 4 mức concurrency.
 Phải: median RPS (cột) và median p95 (đường) của vùng `[11 .. 17]` trong lượt B.*

---

## 6. Phân tích và thảo luận

**6.1. Pool mặc định `10` là điểm nghẽn ở tải trung bình**

Tại `conc = 25`, cả 3 cấu hình lớn hơn (`15 / 20 / 30`) đều vượt trội `10`. Ở mức tải này, số request đồng thời lớn hơn số kết nối, trong khi CPU vẫn còn dư, nên request phải xếp hàng chờ kết nối thay vì được xử lý. Đường `max = 10` (màu xanh dương) trên Hình 1 cũng thấp hẳn tại `conc = 25`.

**6.2. Ở tải cao, điểm nghẽn chuyển sang CPU**

Tại `conc = 50` và `100`, chênh lệch giữa các cấu hình chỉ trong khoảng ~1–5%, và `max = 10` thậm chí nhỉnh hơn một chút về RPS. Nguyên nhân là trên Kaggle, tiến trình Node.js, PostgreSQL và công cụ đo đều chạy chung một máy khoảng 4 vCPU, nên CPU đã bão hòa. Khi đó, tăng thêm kết nối không làm hệ thống xử lý nhanh hơn.

**6.3. Pool quá lớn gây phản tác dụng với tác vụ ghi**

`max = 30` cho throughput `Transfer` thấp nhất tại `conc = 50` (208,3) và `conc = 100` (213,9). Mỗi kết nối PostgreSQL là một tiến trình riêng, nên nhiều kết nối ghi đồng thời làm tăng chi phí chuyển ngữ cảnh và tranh chấp khóa/`fsync`. Điều này phù hợp với phân tích ở mục 3.

**6.4. Vùng `[11 .. 17]` là vùng bão hòa tối ưu, sai số đo lớn hơn chênh lệch thực**

- Lượt A: `15` cao nhất (223,8 RPS). Lượt B: `11` cao nhất (223,5 RPS).
- Cùng một giá trị có thể dao động tới ~10% giữa 2 lượt (ví dụ `12`: 222,3 → 201,1), lớn hơn nhiều so với chênh lệch giữa các giá trị trong cùng một lượt.
- Lần chạy đầu tiên trong mỗi bộ 3 lần luôn thấp hơn (~192–199 RPS) do JIT của V8 và bộ nhớ đệm của PostgreSQL chưa được làm nóng. Việc lấy **median** giúp loại bỏ ảnh hưởng này.

Vì vậy, không thể chọn giá trị chỉ dựa trên một lượt đo đơn lẻ. Nhóm dùng **trung bình 2 lượt** (Bảng 4) làm căn cứ.

---

## 7. Quyết định

**Chốt `DB_POOL_MAX = 15`**, với các lý do:

1. **Độ trễ p95 trung bình thấp nhất** trong vùng `[11 .. 17]` (456,5 ms), đồng thời throughput trung bình chỉ kém mức cao nhất (`11`) **0,6%**, tức là nằm trong sai số đo.
2. **Ổn định qua các lượt đo:** luôn nằm trong nhóm dẫn đầu ở cả 2 lượt; ngược lại, `11` chỉ dẫn đầu ở lượt B.
3. **Khớp ước lượng lý thuyết** (~14–15 kết nối cho máy 4 vCPU).
4. **Còn dư địa cho tải thực tế** gồm cả đọc lẫn ghi đan xen, tốt hơn `11`, trong khi vẫn tránh được chi phí chuyển ngữ cảnh của `20 – 30`.
5. **Dễ mở rộng theo chiều ngang:** chạy được tới 6 instance trong giới hạn `max_connections = 100`.

**Thay đổi mã nguồn** — chỉ một file, `src/infrastructure/prisma/prisma.service.ts`, trong constructor của `PrismaService`:

```ts
// Trước
const adapter = new PrismaPg({ connectionString });

// Sau
const adapter = new PrismaPg({
  connectionString,
  max: Number(process.env.DB_POOL_MAX ?? 15),
});
```

---

Cách dùng: không đặt gì thì pool là 15. Muốn đổi thì đặt biến môi trường, ví dụ `DB_POOL_MAX=20`.

Điểm cần biết: `DB_POOL_MAX` đọc thẳng từ `process.env`, chưa được khai báo trong `src/common/config/env.schema.ts` nên chưa được kiểm tra giá trị (đặt `DB_POOL_MAX=abc` sẽ thành `NaN`). Đây là việc nên làm tiếp.

---

## 8. Phạm vi áp dụng và hướng mở rộng

- **Phạm vi tối ưu hiện tại:** Cấu hình `DB_POOL_MAX = 15` đã tối ưu trọn vẹn cho kiến trúc 1 instance NestJS + 1 PostgreSQL trên hạ tầng ~4 vCPU (vượt điểm nghẽn kết nối ở tải trung bình và giữ p95 thấp nhất ở tải cao).
- **Yếu tố khách quan của môi trường đo:** Client đo, ứng dụng và database chạy chung trên một máy ảo Kaggle nên dao động nền khoảng ~10% là tự nhiên; việc lấy trung vị (median) qua 3 lần lặp và đối chiếu 2 lượt độc lập đã loại bỏ sai số này khi chốt kết quả.
- **Hướng mở rộng khi tăng quy mô:**
  - Khi nâng cấp phần cứng DB server (nhiều vCPU hơn) hoặc tách riêng máy chủ database, chỉ cần cập nhật lại biến môi trường `DB_POOL_MAX` theo công thức ở mục 3 mà không phải sửa mã nguồn.
  - Khi scale ngang vượt quá 6 instance NestJS (chạm ngưỡng `max_connections = 100` của PostgreSQL), bổ sung **PgBouncer** (chế độ transaction pooling) ở tầng trung gian để gom kết nối hiệu quả.

---

## Phụ lục — Cách tái lập kết quả

> Notebook `sa-bankaccount-scaling-benchmark` dưới đây nằm trên tài khoản Kaggle của Wind-ltt06 và **chưa được đưa vào repo**, nên người khác chưa chạy lại được. Cần bổ sung vào `docs-improvement/notebooks/`.

1. Mở notebook Kaggle `sa-bankaccount-scaling-benchmark`, bật **Internet: On**.
2. Chạy các cell Setup (cài Node.js 24 + PostgreSQL, clone repo, `npm ci`, `prisma migrate deploy`, `npm run build`).
3. Chạy **Cell 6 (Phần 1)**: cell tự thực hiện khảo sát diện rộng, Grid Search `[11 .. 17]` và xuất biểu đồ `chart_part1_pool_tuning.png`.
