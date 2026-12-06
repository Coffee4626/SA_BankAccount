# Báo cáo Nghiệm thu Tối ưu `DB_POOL_MAX = 15` cho SA_BankAccount

## 1. Mục tiêu & Bối cảnh
Trong cấu hình ban đầu tại `src/infrastructure/prisma/prisma.service.ts`, `PrismaPg` được khởi tạo chỉ với `connectionString` nên sử dụng giá trị mặc định của thư viện `pg-pool` là **`max = 10` connections**. Khi số lượng request đồng thời tăng lên mức `50–100`, các request vượt ngưỡng 10 phải xếp hàng chờ kết nối ở tầng Node.js, làm tăng độ trễ (`p95`/`p99`).

Báo cáo này ghi nhận **phương pháp tính toán lý thuyết** và **kết quả đo thực nghiệm trên Kaggle** để lựa chọn và nghiệm thu cấu hình tối ưu **`DB_POOL_MAX = 15`** (kèm các tối ưu SQL `lockPairForUpdate` và `createMany` trong `TransferMoneyUseCase` / `PrismaUnitOfWork`).

---

## 2. Cơ sở tính toán lý thuyết

### 2.1. Công thức chuẩn của PostgreSQL (PostgreSQL Wiki / HikariCP)
Số kết nối hoạt động song song hiệu quả nhất trên PostgreSQL được ước lượng theo phần cứng DB server:

$$\text{connections} = (N_{\text{core}} \times 2) + N_{\text{disk}}$$

- Trên môi trường thực nghiệm Kaggle CPU VM ($N_{\text{core}} \approx 4\text{ vCPU}$, ổ đĩa SSD $N_{\text{disk}} = 1$):
  $$(4 \times 2) + 1 = 9 \text{ đến } 10 \text{ connections}$$

### 2.2. Điều chỉnh theo thực tế ứng dụng bằng Định luật Little (Little's Law)
Công thức trên giả định mỗi connection chạy SQL liên tục 100% thời gian. Tuy nhiên trong thực tế của NestJS + Prisma, trong khoảng thời gian giữ connection (đặc biệt bên trong `$transaction`), một phần thời gian được dùng cho xử lý logic JS (validate DTO, tính toán `Money`, serialize JSON, giao tiếp loopback) khiến connection tạm rỗi. Do đó:

$$P_{\text{opt}} \approx \frac{(N_{\text{core}} \times 2) + N_{\text{disk}}}{U_{\text{db}}}$$

Với tỉ lệ thời gian connection thực sự chạy truy vấn DB $U_{\text{db}} \approx 0.65\text{–}0.70$:

$$P_{\text{opt}} \approx \frac{10}{0.67} \approx \mathbf{15}$$

### 2.3. Ràng buộc an toàn khi scale ngang
PostgreSQL mặc định có `max_connections = 100` (trừ `superuser_reserved_connections = 3`, còn tối đa **97** connections cho user app). Khi chạy $K$ instance NestJS song song:

$$P_{\max} \le \left\lfloor \frac{97}{K} \right\rfloor$$

Với `DB_POOL_MAX = 15`, hệ thống có thể chạy tối đa **$6$ instance NestJS** ($6 \times 15 = 90 \le 97$) mà vẫn chừa headroom cho công cụ quản trị và migration.

---

## 3. Kết quả đo thực nghiệm (Benchmark trên Kaggle)

### 3.1. Vòng 1 — Khảo sát diện rộng (`10, 15, 20, 30`) tại `conc = 100`

| Kịch bản (`conc = 100`) | `max = 10` (Mặc định) | `max = 15` | `max = 20` | `max = 30` |
| :--- | :---: | :---: | :---: | :---: |
| **`GET /accounts`** (`RPS` / `p95`) | `413.5` / `222.2ms` | `422.2` / **`122.5ms`** | `413.0` / `178.1ms` | **`441.4`** / `162.3ms` |
| **`Transfer (No Contention)`** (`RPS` / `p95`) | `134.2` / `810.4ms` | **`152.8`** / **`667.5ms`** | `146.3` / `689.7ms` | `142.0` / `712.6ms` |
| **`Transfer (Hot Account)`** (`RPS` / `p95`) | `80.4` / `1309.8ms` | **`92.7`** / **`1098.6ms`** | `90.4` / `1150.1ms` | `89.3` / `1232.6ms` |

**Nhận xét vòng 1:**
- Từ `10 -> 15`: Throughput tăng rõ rệt ở mọi kịch bản; `p95` của `GET /accounts` giảm **45%** (`222.2ms -> 122.5ms`); `Transfer` đạt đỉnh ở `152.8 RPS` (No Contention) và `92.7 RPS` (Hot Account).
- Từ `15 -> 20 -> 30`: Throughput của `Transfer` giảm dần (`152.8 -> 146.3 -> 142.0 RPS`) và `p95` tăng dần do PostgreSQL phải **context-switch** giữa nhiều OS process hơn và tranh chấp `fsync` khi ghi đồng thời trên CPU ít core.

### 3.2. Vòng 2 — Grid Search vùng đỉnh `[12, 13, 14, 15]` (3 lần lặp, lấy trung vị)
Cấu hình đo: `Transfer (No Contention)`, `conc = 100`, `reqs = 400`, chạy warm-up trước khi đo 3 lần để loại nhiễu VM:

| `DB_POOL_MAX` | Các lần chạy (`RPS`) | **Median RPS** | **Median `p95`** |
| :---: | :---: | :---: | :---: |
| **`12`** | `[138.7, 160.1, 165.5]` | `160.1` | **`632.2ms`** |
| **`13`** | `[138.4, 159.8, 169.7]` | `159.8` | `661.4ms` |
| **`14`** | `[141.0, 157.9, 168.2]` | `157.9` | `664.7ms` |
| **`15`** | `[138.3, 162.2, 169.5]` | **`162.2`** | `632.7ms` |

**Nhận xét vòng 2:**
- Dải `[12..15]` là vùng bão hòa tối ưu (optimal plateau) với độ chênh lệch giữa các mức chỉ ~2.7% (`157.9 – 162.2 RPS`).
- **`DB_POOL_MAX = 15`** đạt **`median RPS` cao nhất (`162.2`)** và **`median p95` thấp tương đương mức tốt nhất (`632.7ms` so với `632.2ms`)**.
- Giá trị phải là **số nguyên** vì đại diện cho số kết nối TCP / process vật lý của PostgreSQL (không thể mở số kết nối thập phân).

---

## 4. Kết luận Nghiệm thu
- **Thông số chốt:** `DB_POOL_MAX = 15`.
- **Cơ sở chấp nhận:**
  1. Khớp với tính toán lý thuyết (công thức PostgreSQL kết hợp Little's Law cho môi trường 4 vCPU).
  2. Đạt hiệu năng thực nghiệm tốt nhất ở tải cao (`conc = 100`): `median RPS = 162.2` (+13.8% đến +20.8% so với mức mặc định `10`), `err = 0`.
  3. Đảm bảo an toàn tài nguyên RAM/CPU cho PostgreSQL và hỗ trợ scale ngang tới tối đa 6 instance trước khi cần bổ sung **PgBouncer**.
