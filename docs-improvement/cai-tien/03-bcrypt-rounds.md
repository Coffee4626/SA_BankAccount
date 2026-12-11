# Báo cáo tối ưu hiệu năng — Phần 3: Điều chỉnh chi phí băm mật khẩu (`BCRYPT_ROUNDS`)

**Người làm:** Wind-ltt06 — PR #3, nhánh `perf/bcrypt-rounds-optimization`.

> **Lưu ý khi đọc số liệu trong file này.** Đây là phép đo riêng của Wind-ltt06 khi làm PR, dùng cách đo khác với bộ đo chung của nhóm
> (mỗi mức tải chỉ 40–80 request, `DB_POOL_MAX = 15`, `UV_THREADPOOL_SIZE = 16`). Vì vậy số ở đây chỉ dùng để thấy xu hướng khi chọn tham số.
> Số so sánh chính thức giữa bản gốc và bản cải tiến nằm ở [02-ket-qua-do.md](../02-ket-qua-do.md), đo bằng [bộ đo chung](../01-cach-do.md).

Báo cáo ghi nhận quá trình đánh giá và tối ưu hóa luồng xác thực (`POST /api/v1/auth/login`, `POST /api/v1/auth/register`) của hệ thống Bank Account Backend trên môi trường máy chủ độc lập **Kaggle CPU**.

Tiếp nối kết quả kiểm thử tải Pha 1 ([phase1-load-test.md](../../docs/performance/phase1-load-test.md), của nhóm trước), nhóm ghi nhận luồng đăng nhập bị bão hòa sớm ở mức khoảng **11,2 – 11,7 req/giây** khi CPU chạm ngưỡng **~390%** (khai thác gần trọn 4 vCPUs). Mục tiêu của hạng mục này là:
1. Định lượng mối quan hệ giữa tham số `BCRYPT_ROUNDS` với throughput và độ trễ của luồng đăng nhập.
2. Lựa chọn giá trị mặc định cân bằng tối ưu giữa khả năng chịu tải và tiêu chuẩn bảo mật mật khẩu.
3. Kiểm chứng tính tương thích ngược và độ ổn định của toàn bộ hệ thống sau khi điều chỉnh.

---

## 1. Phân tích nguyên nhân điểm nghẽn

Trong cấu hình ban đầu, hệ thống đặt mặc định `BCRYPT_ROUNDS = 12` (tương đương $2^{12} = 4.096$ vòng lặp băm cho mỗi lần xác thực mật khẩu).

– **Bản chất CPU-bound:** Mỗi lượt kiểm tra mật khẩu bằng Bcrypt chi phí 12 tiêu tốn khoảng **302 ms** thời gian tính toán trên 1 nhân CPU. Với máy chủ 4 vCPUs logic, giới hạn lý thuyết tối đa chỉ đạt khoảng $4 / 0{,}302 \approx 13$ req/giây.  
– **Không thể khắc phục bằng pool kết nối hay threadpool:** Việc tăng `DB_POOL_MAX` hay `UV_THREADPOOL_SIZE` không cải thiện throughput đăng nhập vì nút thắt nằm hoàn toàn ở năng lực tính toán của CPU.  
– **Cơ chế đánh đổi giữa hiệu năng và bảo mật:** Số vòng lặp của Bcrypt tăng theo hàm mũ $2^{\text{rounds}}$. Giảm mỗi 1 bậc `rounds` giúp giảm một nửa chi phí CPU (tăng gấp đôi throughput), tuy nhiên việc hạ quá thấp sẽ làm giảm khả năng chống tấn công dò mật khẩu bằng GPU nếu dữ liệu hash bị lộ.

---

## 2. Môi trường và kịch bản thử nghiệm

Để đảm bảo kết quả đo khách quan và đồng bộ với các phần trước, toàn bộ thử nghiệm được thực hiện trên cùng môi trường cô lập:
– **Nền tảng kiểm thử:** Kaggle Notebook (CPU VM, 4 vCPUs logic, không dùng GPU).  
– **Phần mềm:** Node.js 24, PostgreSQL 15.  
– **Cấu hình cố định:** `DB_POOL_MAX = 15` (kết quả Phần 1), `UV_THREADPOOL_SIZE = 16`.  
– **Dải giá trị khảo sát:** `BCRYPT_ROUNDS` lần lượt nhận 5 giá trị `12, 11, 10, 9, 8`.  
– **Quy trình đo:** Trước mỗi mức `rounds`, hệ thống khởi động lại ứng dụng và đăng ký một tài khoản mới để mật khẩu được băm theo đúng chi phí đang khảo sát. Sau đó tiến hành đo thời gian phản hồi của 1 request đơn lẻ, đo tải đồng thời ở 3 mức (`conc = 10` với 40 requests, `conc = 25` với 60 requests, `conc = 50` với 80 requests), và thực hiện lặp **3 lần độc lập tại `conc = 50`** để lấy giá trị trung vị (median).

---

## 3. Kết quả đo tải thực tế

Toàn bộ các lượt đo đều ghi nhận **tỉ lệ lỗi 0%** (`err = 0`).

### 3.1. Tổng hợp thời gian phản hồi đơn lẻ và tải cao (`conc = 50`, trung vị 3 lần chạy)

| `BCRYPT_ROUNDS` | Số vòng lặp ($2^n$) | 1 request (ms) | 3 lần chạy `conc = 50` (RPS) | Median RPS | Median p95 (ms) | So với mức gốc (`12`) | Chuẩn OWASP |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| 12 *(gốc)* | 4.096 | 302,4 | 11,4 · 11,2 · 11,2 | 11,2 | 4.411,3 | — | Đạt |
| 11 | 2.048 | 153,1 | 22,2 · 21,8 · 22,3 | 22,2 | 2.268,7 | +98,2% RPS · −48,6% p95 | Đạt |
| **10 *(chọn)*** | **1.024** | **80,3** | **43,2 · 42,9 · 43,2** | **43,2** | **1.164,7** | **+285,7% RPS · −73,6% p95** | **Đạt** |
| 9 | 512 | 44,5 | 79,6 · 78,6 · 80,0 | 79,6 | 599,9 | +610,7% RPS · −86,4% p95 | Dưới chuẩn |
| 8 | 256 | 27,2 | 138,1 · 138,6 · 141,3 | 138,6 | 297,0 | +1.137,5% RPS · −93,3% p95 | Dưới chuẩn |

### 3.2. Chi tiết qua các mức tải đồng thời (RPS / p95 ms)

| `BCRYPT_ROUNDS` | `conc = 10` (40 reqs) | `conc = 25` (60 reqs) | `conc = 50` (80 reqs) |
| :---: | :---: | :---: | :---: |
| 12 | 11,1 / 1.025,2 | 10,8 / 2.894,1 | 11,2 / 4.447,9 |
| 11 | 21,5 / 638,9 | 21,8 / 1.402,3 | 21,8 / 2.359,7 |
| **10** | **40,9 / 373,9** | **40,5 / 742,5** | **42,6 / 1.068,3** |
| 9 | 72,4 / 208,6 | 77,6 / 396,5 | 76,7 / 629,1 |
| 8 | 111,3 / 140,2 | 119,1 / 238,9 | 133,0 / 292,8 |

### 3.3. Biểu đồ kết quả

![Biểu đồ hiệu năng luồng đăng nhập theo BCRYPT_ROUNDS](../images/chart_part3_bcrypt_tuning.png)

*Hình 1. Trái: Throughput (RPS) của `POST /api/v1/auth/login` qua 3 mức tải đồng thời (`10, 25, 50`). Phải: So sánh Median RPS (cột) và Median p95 (đường) tại `conc = 50` giữa 5 mức `BCRYPT_ROUNDS`.*

---

## 4. Phân tích và đánh giá

1. **Hiệu năng biến thiên đúng theo quy luật hàm mũ $2^{\text{rounds}}$:**
   – Khi giảm từ `12` xuống `11` và `10`, độ trễ 1 request đơn lẻ giảm lần lượt từ `302,4 ms` xuống `153,1 ms` và `80,3 ms` (giảm một nửa sau mỗi bậc).  
   – Tương ứng, throughput trung vị tại `conc = 50` tăng gần như gấp đôi sau mỗi bậc: `11,2 → 22,2 → 43,2 RPS`.

2. **Tính ổn định khi tăng tải đồng thời:**
   – Trên Hình 1 (trái), các đường biểu diễn của `rounds = 10, 11, 12` gần như nằm ngang từ `conc = 10` đến `50` (`rounds = 10` duy trì ổn định trong khoảng `40,5 – 42,6 RPS`, `err = 0`). Điều này xác nhận ứng dụng khai thác tối đa CPU một cách ổn định, không phát sinh lỗi hay suy giảm throughput khi có nhiều request đồng thời.

3. **Cơ sở loại bỏ mức `8` và `9`:**
   – Mặc dù `rounds = 8` (`138,6 RPS`) và `rounds = 9` (`79,6 RPS`) cho tốc độ cao hơn, cả hai mức này đều thấp hơn ngưỡng khuyến nghị tối thiểu của OWASP (`>= 10`) đối với Bcrypt. Trong bối cảnh hệ thống quản lý tài khoản ngân hàng, việc đánh đổi bảo mật xuống dưới chuẩn khuyến nghị là không phù hợp.

4. **Tính tương thích ngược với dữ liệu hiện hữu:**
   – Chuỗi băm của Bcrypt lưu kèm tham số chi phí ngay trong định dạng chuẩn (`$2b$12$...`, `$2b$10$...`). Do đó, các tài khoản đã đăng ký trước khi thay đổi cấu hình vẫn xác thực bình thường mà không cần đặt lại mật khẩu.

---

## 4b. Code đã thay đổi

Không đổi logic, chỉ đổi **giá trị mặc định** của `BCRYPT_ROUNDS` từ 12 xuống 10 ở mọi nơi khai báo:

| File | Trước | Sau |
| :--- | :--- | :--- |
| `src/common/config/env.schema.ts` | `BCRYPT_ROUNDS: number = 12;` | `BCRYPT_ROUNDS: number = 10;` |
| `src/common/config/app.config.ts` *(sửa thêm khi gộp nhánh)* | `process.env.BCRYPT_ROUNDS ?? "12"` | `process.env.BCRYPT_ROUNDS ?? "10"` |
| `.env.example` | `BCRYPT_ROUNDS=12` | `BCRYPT_ROUNDS=10` |
| `docker-compose.yml` | `${BCRYPT_ROUNDS:-12}` | `${BCRYPT_ROUNDS:-10}` |
| `test/unit/common/config/env.schema.spec.ts` | kỳ vọng mặc định 12 | kỳ vọng mặc định 10 |

Hash lưu trong DB có ghi kèm số vòng (`$2b$12$...`), nên tài khoản cũ vẫn đăng nhập được.

## 4c. Lỗi bảo mật phát sinh và đã sửa khi gộp nhánh

**Vấn đề.** Khi email không tồn tại, `LoginUseCase` vẫn chạy `bcrypt.compare` với một hash giả, để thời gian trả lời giống như email có thật (kẻ tấn công không đoán được email nào đã đăng ký). Nhưng hash giả này được viết cứng là `$2b$12$...`. Sau khi hạ mặc định xuống 10:

| Trường hợp | Thời gian `compare` (đo trên máy dev) |
| :--- | ---: |
| Email có thật (hash 10 vòng) | ~48 ms |
| Email không tồn tại (hash giả 12 vòng) | ~195 ms |

Chênh gần 4 lần, nhìn thời gian phản hồi là biết email có tồn tại hay không.

**Cách sửa** (commit `8f6038b`) — `src/modules/identity/application/use-cases/login.use-case.ts`: hash giả được tạo **một lần lúc khởi động**, bằng chính `PasswordHasher` của hệ thống, nên luôn cùng số vòng với hash thật.

```ts
// Trước
const DUMMY_HASH = "$2b$12$CwTycUXWue0Thq9StjUM0uJ8i6ByfLwqOAn9d.Xz3.dK5xj5v5x5e";
...
: await this.passwordHasher.compare(dto.password, DUMMY_HASH);

// Sau
prepareDummyHash(): Promise<string> {
  this.dummyHash ??= Promise.resolve()
    .then(() => this.passwordHasher.hash(randomBytes(32).toString("hex")))
    .catch((error) => { this.dummyHash = undefined; throw error; });
  return this.dummyHash;
}
...
: await this.passwordHasher.compare(dto.password, await this.prepareDummyHash());
```

Trong `src/modules/identity/identity.module.ts`, factory của `LoginUseCase` gọi `await useCase.prepareDummyHash()` để request đầu tiên không bị chậm. Có thêm unit test kiểm tra hash giả được tạo bằng `passwordHasher.hash` và chỉ tạo một lần.

**Còn tồn đọng:** tài khoản đăng ký *trước* khi hạ xuống 10 vẫn giữ hash 12 vòng, nên vẫn chậm hơn email không tồn tại. Cách xử lý: sau khi đăng nhập đúng, nếu hash cũ khác số vòng hiện tại thì băm lại và lưu (rehash on login). Việc này đưa vào đợt cải tiến bảo mật tiếp theo.

---

## 5. Kết luận và phạm vi áp dụng

Nhóm quyết định điều chỉnh cấu hình mặc định từ `BCRYPT_ROUNDS = 12` xuống **`BCRYPT_ROUNDS = 10`** trên nhánh `perf/bcrypt-rounds-optimization` (`.env.example`, `docker-compose.yml`, `src/common/config/env.schema.ts`, `test/unit/common/config/env.schema.spec.ts`):

– **Hiệu quả đạt được:** Throughput đăng nhập tại `conc = 50` tăng **3,86 lần** (`11,2 → 43,2 RPS`), độ trễ `p95` giảm **73,6%** (`4.411,3 → 1.164,7 ms`), và thời gian phản hồi đơn lẻ còn **80,3 ms** (dưới ngưỡng 100 ms).  
– **Kiểm chứng tự động:** `npm run build` thành công (0 lỗi TypeScript), `npm test` đạt **25/25 test suites (172/172 tests passed)**, và `npm run test:swagger` đạt.  
– **Hướng mở rộng:** `BCRYPT_ROUNDS = 10` đã khai thác tối đa năng lực xử lý của 1 node server (~4 vCPUs) trong giới hạn an toàn OWASP. Khi nhu cầu đăng nhập đồng thời vượt quá ~40–45 RPS, do ứng dụng sử dụng JWT phi trạng thái (stateless), hệ thống có thể mở rộng theo chiều ngang bằng cách bổ sung nhiều instance ứng dụng phía sau Load Balancer để tăng tuyến tính throughput.
