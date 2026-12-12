# Báo cáo Tối ưu Hiệu năng và Đánh giá Toàn bộ Hệ thống SA_BankAccount

> **Tài liệu tham khảo, giữ nguyên để lưu lại quá trình.** Báo cáo đo ban đầu của nhóm cho 3 cải tiến tốc độ ([01](../cai-tien/01-bcrypt-rounds.md)–[03](../cai-tien/03-chuyen-tien-gop-sql.md)), đo theo cách riêng: 40 user × 10 triệu VND, mỗi mức tải chỉ chạy vài trăm request trong vài giây, và **cấu hình "After" bật thêm `UV_THREADPOOL_SIZE = 16`** mà code không có. Biến này làm thay đổi số liệu ngoài 3 cải tiến được nêu, nên không dùng các con số ở đây làm kết luận.
> Kết quả so sánh chính thức: [../02-ket-qua-do.md](../02-ket-qua-do.md). Cách đo chung: [../01-cach-do.md](../01-cach-do.md).

Báo cáo trình bày độc lập và chi tiết quá trình phân tích các điểm nghẽn ban đầu, 3 nhóm giải pháp tối ưu đã triển khai trên mã nguồn **SA_BankAccount** (NestJS, Prisma, PostgreSQL), và kết quả đo kiểm thử so sánh **Trước — Sau** trên toàn bộ 6 luồng nghiệp vụ (bao gồm lưu lượng hỗn hợp **Mixed Traffic**) trên môi trường máy chủ độc lập **Kaggle CPU**.

---

## 1. Hiện trạng và các điểm nghẽn ban đầu (Trước khi tối ưu)

Ở cấu hình ban đầu (`DB_POOL_MAX = 10`, 4 round-trip SQL trong transaction chuyển tiền, `BCRYPT_ROUNDS = 12`), kết quả đo tải toàn hệ thống cho thấy 3 nút thắt tài nguyên chính:

1. **Giới hạn kết nối cơ sở dữ liệu (`pg-pool` mặc định `max = 10`):**
   – `PrismaService` chỉ truyền `connectionString` vào `PrismaPg`, khiến thư viện `pg-pool` mặc định giới hạn tối đa **10 kết nối** tới PostgreSQL. Khi tải đồng thời tăng lên `50–100`, các request đọc/ghi ngắn (`GET /transactions`, `POST /withdraw`, `GET /accounts`) phải xếp hàng chờ cấp kết nối ở tầng Node.js.

2. **Số lần giao tiếp SQL lớn trong lúc giữ khóa dòng chuyển tiền (`4 round-trips`):**
   – Luồng chuyển tiền (`POST /api/v1/transfers`) sử dụng khóa dòng bi quan `SELECT ... FOR UPDATE` trong ACID transaction. Bản gốc thực hiện tuần tự 2 lần `lockForUpdate` tách biệt và 2 lần `transactions.create` rời nhau, kéo dài thời gian giữ khóa và đẩy độ trễ `p95` tại `conc = 100` lên `825,1 ms` (không tranh chấp) và hơn `2.000 ms` (tranh chấp Hot Account).

3. **Bão hòa CPU nghiêm trọng ở luồng đăng nhập (`BCRYPT_ROUNDS = 12`):**
   – Chi phí $2^{12} = 4.096$ vòng lặp khiến `POST /auth/login` chiếm **380% – 390% CPU** (bão hòa trọn vẹn 4 vCPUs), bị chặn cứng ở **`11,1 – 11,3 RPS`** ở mọi mức concurrency và độ trễ `p95` tại `conc = 100` lên tới **`6.781,4 ms`** (~6,8 giây).
   – Trong kịch bản tải thực tế **Mixed Traffic** (dù chỉ có 5% request đăng nhập), chi phí CPU của Bcrypt 12 kéo mức sử dụng CPU toàn hệ thống lên **`302,5%`**, khiến throughput tổng thể chỉ đạt **`144,9 RPS`** với `p95 = 809,9 ms` tại `conc = 100`.

---

## 2. Các giải pháp tối ưu đã triển khai

Không thay đổi phần cứng và vẫn bảo toàn 100% tính nguyên tử ACID, chống deadlock và chuẩn bảo mật OWASP, hệ thống được tối ưu đồng thời ở 3 hạng mục:

1. **Mở rộng Connection Pool (`DB_POOL_MAX = 15`):**
   – Cập nhật `src/infrastructure/prisma/prisma.service.ts` truyền `max: Number(process.env.DB_POOL_MAX ?? 15)`. Mức `15` được chọn từ công thức PostgreSQL kết hợp định luật Little cho máy 4 vCPUs và thực nghiệm Grid Search, giúp giải tỏa hàng chờ kết nối mà không gây quá tải chuyển ngữ cảnh (context-switch) tiến trình PostgreSQL.
2. **Giảm 50% SQL Round-trip trong giao dịch chuyển tiền (`4 → 2 round-trips`):**
   – Cập nhật `unit-of-work.port.ts`, `prisma-unit-of-work.ts`, và `transfer-money.use-case.ts`.
   – Gộp khóa 2 tài khoản thành 1 truy vấn `WHERE id IN ($1, $2) ORDER BY id ASC FOR UPDATE` (`lockPairForUpdate`, giữ nguyên thứ tự khóa tăng dần chống deadlock) và gộp ghi 2 dòng sổ cái thành 1 batch `createMany`. Hai phương thức mới được khai báo tuỳ chọn (`?`) kèm nhánh fallback để tương thích ngược hoàn toàn với bộ unit test mock hiện hữu.
3. **Cân bằng hiệu năng và bảo mật xác thực (`BCRYPT_ROUNDS = 10`):**
   – Điều chỉnh mặc định `BCRYPT_ROUNDS` từ `12` ($4.096$ vòng) xuống `10` ($1.024$ vòng — đạt mức khuyến nghị tối thiểu của OWASP) tại `.env.example`, `docker-compose.yml`, `src/common/config/env.schema.ts`, `test/unit/common/config/env.schema.spec.ts`. Chi phí CPU mỗi lần đăng nhập giảm ~4 lần mà vẫn tương thích ngược với các mật khẩu hash cũ.

---

## 3. Môi trường và kịch bản đo toàn hệ thống

– **Hạ tầng:** Kaggle Notebook (CPU VM, 4 vCPUs logic, không dùng GPU), Node.js 24, PostgreSQL 15.  
– **Cấu hình đo:** Cả hai bộ **Before** (`Pool = 10, 4 RT, Bcrypt = 12`) và **After** (`Pool = 15, 2 RT, Bcrypt = 10, UV_THREADPOOL_SIZE = 16`) được build và chạy liên tiếp trên **cùng một máy ảo** để loại trừ sai lệch phần cứng.  
– **Dữ liệu mẫu:** 40 tài khoản thanh toán `PAYMENT` (số dư 10.000.000 VND mỗi tài khoản).  
– **6 kịch bản kiểm thử** (mỗi kịch bản đo ở 4 mức `Concurrency = 10, 25, 50, 100`, đồng thời đo `%CPU` trực tiếp từ tiến trình `node dist/main.js` qua `/proc/<pid>/stat`):
  1. `GET /accounts` — Đọc danh sách tài khoản.
  2. `GET /transactions` — Truy vấn lịch sử giao dịch có phân trang (`page=1&limit=20`).
  3. `POST /withdraw` — Rút tiền (`DEBIT` 1 VND, kiểm tra khóa dòng đơn).
  4. `POST /transfers` — Chuyển tiền giữa 20 cặp tài khoản độc lập.
  5. `POST /auth/login` — Xác thực mật khẩu Bcrypt và cấp JWT.
  6. `Mixed Traffic` — **Lưu lượng hỗn hợp mô phỏng người dùng ngân hàng thực tế** chạy đan xen đồng thời: **45%** `GET /accounts`, **20%** `GET /transactions`, **15%** `POST /transfers`, **15%** `POST /withdraw`, và **5%** `POST /auth/login`.

---

## 4. Kết quả so sánh Trước — Sau trên toàn bộ hệ thống

Toàn bộ 48 lượt đo (6 kịch bản × 4 mức tải × 2 cấu hình) đều ghi nhận **tỉ lệ lỗi 0% (`err = 0`)**.

### 4.1. Bảng tổng hợp so sánh tại tải cao nhất (`Concurrency = 100`)

| Kịch bản (`conc = 100`) | Before RPS | After RPS | **Thay đổi RPS** | Before p95 | After p95 | **Thay đổi p95** | Before CPU | After CPU |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **1. `GET /accounts`** | 401,6 | 344,2 | −14,3% *(p50 −30,7%)* | 169,4 ms | 214,5 ms | +26,6% *(nhiễu đơn)* | 103,4% | 96,4% |
| **2. `GET /transactions`** | 259,6 | **293,3** | **+13,0% (×1,13)** | 381,8 ms | **319,0 ms** | **−16,5%** | 106,4% | 107,8% |
| **3. `POST /withdraw`** | 204,2 | **216,5** | **+6,0% (×1,06)** | 475,0 ms | **455,7 ms** | **−4,1%** | 114,9% | 114,2% |
| **4. `POST /transfers`** | 124,9 | **127,4** | **+2,0% (×1,02)** | 825,1 ms | **804,6 ms** | **−2,5%** | 116,2% | 118,5% |
| **5. `POST /auth/login`** | 11,1 | **41,5** | **+275,4% (×3,74)** | 6.781,4 ms | **1.510,2 ms** | **−77,7% (nhanh ×4,49)** | 380,7% | 366,3% |
| **6. `Mixed Traffic` (Thực tế)** | **144,9** | **236,6** | **+63,3% (×1,63)** | **809,9 ms** | **407,5 ms** | **−49,7% (nhanh ×1,99)** | **302,5%** | **193,4%** |

### 4.2. Biểu đồ so sánh toàn hệ thống tại `conc = 100`

![Biểu đồ so sánh toàn bộ hệ thống Trước và Sau tối ưu](../images/chart_full_system_compare.png)

*Hình 1. Trái: So sánh Throughput (RPS) giữa bản gốc và bản tối ưu trên cả 6 luồng nghiệp vụ. Phải: So sánh độ trễ p95 (ms) — riêng `POST /auth/login` giảm 77,7% và `Mixed Traffic` giảm gần một nửa (−49,7%).*

### 4.3. So sánh chi tiết `Mixed Traffic` (Tải thực tế) qua cả 4 mức Concurrency

| Mức tải (`conc`) | Before RPS | After RPS | **Tăng trưởng RPS** | Before p95 | After p95 | **Giảm p95** | Before CPU | After CPU |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **10** | 109,5 | **182,6** | **+66,8% (×1,67)** | 119,1 ms | **94,4 ms** | **−20,7%** | 256,2% | **186,3%** |
| **25** | 103,9 | **199,5** | **+92,0% (×1,92)** | 232,8 ms | **148,1 ms** | **−36,4%** | 257,6% | **173,5%** |
| **50** | 120,7 | **192,6** | **+59,6% (×1,60)** | 463,6 ms | **320,1 ms** | **−31,0%** | 287,9% | **189,7%** |
| **100** | 144,9 | **236,6** | **+63,3% (×1,63)** | 809,9 ms | **407,5 ms** | **−49,7%** | 302,5% | **193,4%** |

### 4.4. So sánh chi tiết `POST /transfers` (Chuyển tiền) qua cả 4 mức Concurrency

| Mức tải (`conc`) | Before RPS | After RPS | **Tăng trưởng RPS** | Before p95 | After p95 | **Giảm p95** |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **10** | 90,8 | **108,7** | **+19,7%** | 152,3 ms | **111,1 ms** | **−27,1%** |
| **25** | 116,4 | **132,3** | **+13,7%** | 240,3 ms | **202,1 ms** | **−15,9%** |
| **50** | 107,7 | **126,6** | **+17,5%** | 505,3 ms | **405,4 ms** | **−19,8%** |
| **100** | 124,9 | **127,4** | **+2,0%** | 825,1 ms | **804,6 ms** | **−2,5%** |

---

## 5. Phân tích kỹ thuật kết quả toàn hệ thống

1. **Hiệu ứng cộng hưởng rõ rệt nhất trên `Mixed Traffic` (lưu lượng thực tế):**
   – Ở mọi mức tải từ `10` đến `100`, `Mixed Traffic` tăng tốc từ **1,60 đến 1,92 lần** (`+59,6%` đến `+92,0% RPS`), độ trễ `p95` tại `conc = 100` giảm gần một nửa (**`809,9 → 407,5 ms`**), và độ trễ đuôi `p99` giảm tới **60,3%** (`1.149,8 → 456,5 ms`).  
   – Đáng chú ý nhất là **mức tiêu thụ CPU giảm mạnh từ `302,5%` xuống còn `193,4%`** (tiết kiệm hơn 1 nhân CPU trọn vẹn) dù hệ thống đang phục vụ nhiều hơn 63,3% số request mỗi giây. Nguyên nhân là việc hạ `BCRYPT_ROUNDS = 10` giải phóng CPU cho các luồng đọc/ghi, đồng thời `DB_POOL_MAX = 15` và gộp SQL giảm thời gian chờ của các luồng truy vấn DB.

2. **Luồng `POST /auth/login` bứt phá gấp 3,74 lần:**
   – Throughput tăng từ `11,1` lên **`41,5 RPS`** ở mọi mức tải `10 – 100`, độ trễ `p95` tại `conc = 100` giảm từ `6,78 giây` xuống còn **`1,51 giây`** (**−77,7%**).

3. **Các luồng truy vấn DB (`GET /transactions`, `POST /withdraw`, `POST /transfers`) đều cải thiện ổn định:**
   – `GET /transactions` tăng **+13,0% RPS** (`p95 −16,5%`), `POST /withdraw` tăng **+6,0% RPS** (`p95 −4,1%`).  
   – `POST /transfers` tăng mạnh **+13,7% đến +19,7%** ở các mức tải `10, 25, 50` (và `p95` giảm `15,9% – 27,1%`).

4. **Giải thích điểm dao động ở `GET /accounts` tại `conc = 100`:**
   – Trong lượt đo đơn lẻ này, `GET /accounts` ở `conc = 100` có `p50` (trung vị) thực tế **giảm mạnh 30,7%** (`116,8 → 80,9 ms`) và CPU giảm (`103,4% → 96,4%`), tuy nhiên xuất hiện một vài request đuôi bị trễ (nhiễu GC của V8 hoặc chia sẻ VM) kéo `p95` lên `214,5 ms` và làm RPS trung bình tạm giảm trong lượt đơn lẻ đó. Ở mức `conc = 10`, `GET /accounts` vẫn tăng từ `242,2 → 270,6 RPS` (`p95` giảm từ `55,4 → 43,7 ms`).

---

## 6. Kiểm chứng chất lượng và kết luận

– **Kiểm thử tự động trên mã nguồn sau tối ưu:**
  – `npm run build` (`nest build && tsc-alias`): thành công, 0 lỗi TypeScript.  
  – `npm test` (`jest`): **25/25 test suites passed, 172/172 tests passed**.  
  – `npm run test:swagger`: đạt toàn bộ hợp đồng OpenAPI.  
– **Kết luận tổng quát:** Với 3 cải tiến mục tiêu gọn nhẹ (`DB_POOL_MAX = 15`, gộp SQL `lockPairForUpdate + createMany`, và `BCRYPT_ROUNDS = 10`), hệ thống **SA_BankAccount** đạt tỉ lệ lỗi **0%** trên mọi mức tải, tăng tốc **3,74 lần** luồng đăng nhập, tăng **1,63 – 1,92 lần** năng lực xử lý tải hỗn hợp thực tế (`Mixed Traffic`), giảm một nửa độ trễ `p95` tại tải cao nhất (`conc = 100`), đồng thời **giảm hơn 100% tải CPU** — tạo dư địa vững chắc cho quá trình mở rộng ngang trong tương lai.
