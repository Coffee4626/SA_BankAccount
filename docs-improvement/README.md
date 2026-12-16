# Cải tiến hệ thống ngân hàng SA_BankAccount

## Tóm tắt

Phase 1 là hệ thống ngân hàng của một nhóm khác (`HUY-TD16/SA_BankAccount`), viết bằng NestJS, Prisma và PostgreSQL. Hệ thống chạy đúng các nghiệp vụ cơ bản nhưng còn những vấn đề nghiêm trọng ở cả bốn mảng:

- **Tốc độ:** mật khẩu băm bcrypt 12 vòng làm đăng nhập kẹt ở khoảng 11 lần/giây và chiếm hết 4 lõi CPU. API chạy một tiến trình Node nên các chức năng khác dừng ở mức 1 lõi.
- **Chịu tải:** khi nhiều người đăng nhập, bcrypt lấy hết CPU, xem tài khoản và chuyển tiền chậm theo.
- **Bảo mật:** không giới hạn số lần thử mật khẩu, token không thu hồi được, không có nhật ký ai đã nạp, rút, chuyển tiền.
- **Nghiệp vụ:** gửi lại lệnh chuyển cùng `Idempotency-Key` nhưng khác số tiền vẫn nhận `200`; nạp, rút gửi lại khi mạng rớt thì bị trừ hai lần.

Nhóm xử lý các vấn đề này qua 4 đợt. Các kỹ thuật chính là: hạ bcrypt còn 10 vòng kèm **bulkhead** giới hạn số phép băm chạy cùng lúc; ghi số dư, sổ cái và nhật ký trong **một câu SQL (CTE)**; **`Idempotency-Key`** cho mọi lệnh tiền; **refresh token** dùng một lần và **nhật ký kiểm toán** chỉ thêm; chạy API nhiều tiến trình bằng **Node cluster**, chia sẻ trạng thái bảo mật qua **Redis** (Lua, pub/sub); **phân trang bằng con trỏ**.

Mọi số đo dùng lại nguyên setting của Phase 1 trên Kaggle. So với bản ngay trước mỗi đợt, đăng nhập của một người nhanh hơn 74%, toàn hệ thống phục vụ thêm 88% request, rút và chuyển tiền tăng 45% và 68%, chạy 4 tiến trình thì xem danh sách tăng 47% (Hình 1). Số dư khớp sổ cái ở mọi lượt đo. Có một kết quả âm: trên máy 4 lõi dùng chung với PostgreSQL, 4 tiến trình làm tải hỗn hợp chậm đi. Một lần đo bổ sung cho thấy 2 tiến trình giữ được phần tăng của từng chức năng mà tải hỗn hợp vẫn nhanh hơn 1 tiến trình 7%, nên nhóm chọn 2 tiến trình làm mặc định.

![Hình 1](images/hinh-tong-quan.png)

**Hình 1: Kết quả chính và việc đã làm.** (a) Thay đổi so với bản ngay trước đợt, đo trong cùng một lần chạy; xanh là tốt hơn. (b) Số thay đổi mỗi đợt theo mảng.

## 1. Vấn đề của Phase 1

Nhóm đọc code, chạy lại bộ đo của Phase 1 và tìm được 17 vấn đề. Bảng 1 xếp chúng theo mảng, kèm đợt đã sửa và trang mô tả chi tiết.

**Bảng 1: Vấn đề của Phase 1.**

| Mảng | Vấn đề | Hệ quả | Đợt | Chi tiết |
| :--- | :--- | :--- | :---: | :---: |
| Tốc độ | bcrypt 12 vòng | Đăng nhập kẹt ở ~11 lần/giây, chiếm cả 4 lõi | 1 | [01](cai-tien/01-bcrypt-rounds.md) |
| Tốc độ | Pool kết nối DB mặc định 10 | Tải vừa: request chờ kết nối dù CPU còn dư | 1 | [02](cai-tien/02-connection-pool.md) |
| Tốc độ | Chuyển tiền gửi 4 câu SQL trong lúc giữ khoá | Lệnh vào cùng tài khoản chờ nhau lâu | 1 | [03](cai-tien/03-chuyen-tien-gop-sql.md) |
| Tốc độ | Phân trang lịch sử bằng `OFFSET` + `COUNT(*)` | Lịch sử càng dài càng chậm | 4 | [12](cai-tien/12-phan-trang-con-tro.md) |
| Chịu tải | Không giới hạn số phép bcrypt cùng lúc | Nhiều người đăng nhập làm mọi chức năng chậm | 1 | [04](cai-tien/04-bulkhead-dang-nhap.md) |
| Chịu tải | `429`, `503` không nói khi nào thử lại; `DB_POOL_MAX` sai thành `NaN` | Client gửi lại dồn dập; cấu hình sai không báo | 2 | [06](cai-tien/06-header-va-body.md) |
| Chịu tải | API chạy 1 tiến trình Node | Xem danh sách, chuyển tiền dừng ở 1 lõi CPU | 4 | [11](cai-tien/11-nhieu-tien-trinh-redis.md) |
| Bảo mật | Thử mật khẩu không giới hạn | Dò được mật khẩu | 2 | [05](cai-tien/05-chong-do-mat-khau.md) |
| Bảo mật | Email không tồn tại trả lời nhanh hơn email có thật | Đoán được email đã đăng ký | 1, 2 | [01](cai-tien/01-bcrypt-rounds.md), [05](cai-tien/05-chong-do-mat-khau.md) |
| Bảo mật | JWT không cố định thuật toán | Token ký bằng thuật toán khác vẫn được nhận | 2 | [05](cai-tien/05-chong-do-mat-khau.md) |
| Bảo mật | Body trên 100 KB trả `500`; lộ `X-Powered-By`; thiếu header bảo mật | Lỗi server giả, lộ công nghệ | 2 | [06](cai-tien/06-header-va-body.md) |
| Bảo mật | Không ghi lại ai nạp, rút, chuyển tiền | Có tranh chấp thì không truy được | 3 | [09](cai-tien/09-nhat-ky-kiem-toan.md) |
| Bảo mật | Access token sống 60 phút, không đăng xuất được | Token lộ là dùng được đến hết hạn | 3 | [10](cai-tien/10-refresh-token.md) |
| Bảo mật | Giới hạn, khoá email, phiên thu hồi chỉ nằm trong bộ nhớ một tiến trình | Chạy N tiến trình thì dò được N lần nhiều hơn | 4 | [11](cai-tien/11-nhieu-tien-trinh-redis.md) |
| Nghiệp vụ | Cùng `Idempotency-Key`, khác số tiền vẫn trả `200` | Client tưởng lệnh mới đã chuyển | 1 | [07](cai-tien/07-idempotency-chuyen-tien.md) |
| Nghiệp vụ | Số tiền đọc từ DB là `Decimal` dù khai báo `string` | So sánh số tiền sai | 1 | [07](cai-tien/07-idempotency-chuyen-tien.md) |
| Nghiệp vụ | Nạp, rút không có `Idempotency-Key` | Gửi lại thì nạp, rút hai lần | 2 | [08](cai-tien/08-idempotency-nap-rut.md) |

## 2. Bốn đợt cải tiến

Các cải tiến được chia thành 4 đợt theo thứ tự ưu tiên ([03](03-huong-phat-trien.md#1-cách-xếp-thứ-tự)): trước hết là chỗ nghẽn đã đo được (đợt 1), sau đó là lỗi có thể làm mất tiền hoặc lộ dữ liệu (đợt 2, 3), cuối cùng là thay đổi kiến trúc để dùng hết CPU (đợt 4). Mỗi đợt được đo lại cùng bản ngay trước nó. Bảng 2 tóm tắt cả 4 đợt; các mục sau đi vào từng đợt.

**Bảng 2: Tóm tắt 4 đợt.**

| Đợt | Mục tiêu | Kỹ thuật chính | Kết quả |
| :---: | :--- | :--- | :--- |
| 1 | Bỏ chỗ nghẽn đăng nhập, giữ CPU khi tải hỗn hợp | bcrypt 10 vòng, bulkhead, gộp SQL chuyển tiền, pool 15 | Đăng nhập p95 −74%, toàn hệ thống +88% |
| 2 | Chặn dò mật khẩu, chặn trừ tiền hai lần | Giới hạn theo IP, khoá email, JWT HS256, helmet, `Idempotency-Key` nạp/rút | 8 lỗi đã chặn, tốc độ không đổi (±5%) |
| 3 | Truy vết giao dịch, thu hồi được token | Nhật ký kiểm toán chỉ thêm, refresh token dùng 1 lần, ghi tiền bằng 1 câu CTE | Rút +45%, chuyển +68% |
| 4 | Dùng hết CPU mà không mở lỗ bảo mật | Node cluster, Redis (Lua, pub/sub), phân trang con trỏ | Xem danh sách +47%, chuyển +29%; chọn 2 tiến trình: tải hỗn hợp +7% |

### 2.1 Đợt 1: tốc độ và chịu tải

Đợt 1 nhắm vào ba chỗ nghẽn thấy được từ số đo Phase 1: bcrypt, pool kết nối và số câu SQL khi chuyển tiền. Tham số được chọn bằng một lần đo riêng trước khi sửa ([tham khảo](tham-khao/bao-cao-do-scale-ban-dau.md)).

| # | Cải tiến | Mảng | Trước → sau |
| :---: | :--- | :--- | :--- |
| [01](cai-tien/01-bcrypt-rounds.md) | Hạ bcrypt xuống mức tối thiểu OWASP; hash giả cho email không tồn tại cùng số vòng | Tốc độ, bảo mật | 12 → 10 vòng |
| [02](cai-tien/02-connection-pool.md) | Tăng pool kết nối DB, kiểm tra cấu hình | Tốc độ | 10 → 15 kết nối |
| [03](cai-tien/03-chuyen-tien-gop-sql.md) | Khoá 2 tài khoản bằng 1 câu theo thứ tự cố định, ghi 2 dòng sổ cái bằng 1 câu | Tốc độ | 4 → 2 câu khi giữ khoá |
| [04](cai-tien/04-bulkhead-dang-nhap.md) | Bulkhead: tối đa 2 phép bcrypt cùng lúc, quá thì trả `503` ngay | Chịu tải | Không giới hạn → 2 |
| [07](cai-tien/07-idempotency-chuyen-tien.md) | Cùng key khác nội dung → `409`; số tiền đúng kiểu `string` | Nghiệp vụ | `200` → `409` |

Hạ bcrypt là thay đổi có tác dụng lớn nhất: đăng nhập của một người từ 325 ms còn 84 ms (Hình 2b). Khi tắt bulkhead, đăng nhập đạt 43 lần/giây, gấp 3,8 bản gốc (Hình 2a).

![Hình 2](images/hinh-dot-1-dang-nhap.png)

**Hình 2: Đăng nhập.** (a) Request thành công mỗi giây theo số người dùng. Bulkhead giới hạn ở khoảng 22/s và trả `503` cho phần dư. (b) p95 khi một người đăng nhập.

Bulkhead có tác dụng rõ khi các chức năng chạy cùng lúc. Giới hạn bcrypt ở 2 phép giữ CPU cho các chức năng khác: xem danh sách, lịch sử giao dịch gần gấp đôi, tổng request thành công tăng 88% (Hình 3).

![Hình 3](images/hinh-dot-1-toan-he-thong.png)

**Hình 3: Toàn hệ thống cùng lúc (72 người dùng, 10 chức năng).** (a) Từng chức năng, bản gốc so với đợt 2. (b) Tổng request thành công theo cấu hình bulkhead. Tắt bulkhead, bcrypt chiếm CPU và tổng chỉ còn 183.

Đợt 1 **không** tăng mức cao nhất của xem danh sách, rút và chuyển tiền: API chạy một tiến trình Node, CPU kín 1 lõi trước khi DB thành vấn đề ([02 §2.1](02-ket-qua-do.md#21-từng-chức-năng)). Đây là lý do của đợt 4.

### 2.2 Đợt 2: bảo mật và đúng tiền

Sau đợt 1, nhóm xếp các việc còn lại theo mức rủi ro và chọn 8 việc nhỏ có thể dẫn tới mất tiền hoặc lộ dữ liệu.

| # | Cải tiến | Mảng |
| :---: | :--- | :--- |
| [05](cai-tien/05-chong-do-mat-khau.md) | Giới hạn `/auth/*` 60 request/phút mỗi IP; khoá email 15 phút sau 5 lần sai, cả email không tồn tại | Bảo mật |
| [05](cai-tien/05-chong-do-mat-khau.md) | Băm lại hash 12 vòng cũ sau khi đăng nhập đúng | Bảo mật |
| [05](cai-tien/05-chong-do-mat-khau.md) | JWT chỉ nhận HS256, từ chối `alg: none` | Bảo mật |
| [06](cai-tien/06-header-va-body.md) | Header bảo mật (helmet), body tối đa 16 KB → `413` | Bảo mật |
| [06](cai-tien/06-header-va-body.md) | `Retry-After` cho `429`, `503`; kiểm `DB_POOL_MAX` lúc khởi động | Chịu tải |
| [04](cai-tien/04-bulkhead-dang-nhap.md) | Hàng đợi bulkhead 0 → 4, chốt từ số đo | Chịu tải |
| [08](cai-tien/08-idempotency-nap-rut.md) | `Idempotency-Key` cho nạp, rút: gửi lại trả giao dịch cũ, kể cả 5 request cùng lúc | Nghiệp vụ |

Đợt 2 không làm hệ thống chậm đi: so với đợt 1, mọi chức năng lệch trong ±5% và không theo một chiều. Hàng đợi bulkhead 4 tăng tổng request thành công 3,9% và giảm `503` 17% so với hàng đợi 0 ([02 §2.3](02-ket-qua-do.md#23-chốt-mặc-định-bulkhead)).

### 2.3 Đợt 3: kiểm toán và phiên đăng nhập

Đợt 3 làm hai việc bảo mật còn lại, rồi sửa chi phí tốc độ chúng gây ra.

| # | Cải tiến | Mảng |
| :---: | :--- | :--- |
| [09](cai-tien/09-nhat-ky-kiem-toan.md) | Nhật ký kiểm toán cho nạp, rút, chuyển: ai, tài khoản, số tiền, kết quả, IP, kể cả request bị từ chối. DB chặn sửa, xoá | Bảo mật |
| [10](cai-tien/10-refresh-token.md) | Access token 15 phút + refresh token dùng 1 lần; đăng xuất chặn token ngay; dùng lại refresh token cũ thì thu hồi cả phiên | Bảo mật |
| [09](cai-tien/09-nhat-ky-kiem-toan.md) | Ghi số dư, sổ cái, nhật ký trong 1 câu SQL (CTE) | Tốc độ |

Bản đầu ghi nhật ký bằng một câu `INSERT` riêng sau khi đã khoá tài khoản, nên giữ khoá lâu hơn và làm rút tiền chậm 11–17%. Gộp cả ba thao tác vào một câu không chỉ lấy lại phần mất mà còn vượt bản trước đợt 3, vì trước đó rút tiền cần 2 câu và chuyển tiền cần 4 câu trong lúc giữ khoá (Hình 4).

![Hình 4](images/hinh-dot-3.png)

**Hình 4: Chi phí nhật ký và cách sửa.** (a) Mức cao nhất của rút và chuyển tiền. (b) p95 khi mọi người rút cùng một tài khoản: khoá ngắn hơn thì hàng chờ ngắn hơn, ở 20 người p95 từ 298 ms còn 20 ms.

### 2.4 Đợt 4: nhiều tiến trình

Chỗ nghẽn còn lại sau đợt 3 là một tiến trình Node. Nhưng giới hạn theo IP, khoá email và danh sách phiên đã thu hồi đều nằm trong bộ nhớ của tiến trình. Bật nhiều tiến trình trước thì tốc độ tăng nhưng lỗ bảo mật mở ra, nên nhóm đưa trạng thái này ra Redis trước.

| # | Cải tiến | Mảng |
| :---: | :--- | :--- |
| [11](cai-tien/11-nhieu-tien-trinh-redis.md) | Giới hạn IP, khoá email đếm chung trong Redis bằng script Lua (nguyên tử); phiên thu hồi báo cho mọi tiến trình qua pub/sub. Redis lỗi thì cho qua và ghi log | Bảo mật |
| [11](cai-tien/11-nhieu-tien-trinh-redis.md) | Node cluster với `API_WORKERS` tiến trình; tiến trình chết thì tạo lại; cấu hình thiếu Redis thì không khởi động | Chịu tải |
| [12](cai-tien/12-phan-trang-con-tro.md) | Phân trang lịch sử giao dịch bằng con trỏ, bỏ `OFFSET` và `COUNT(*)`; client cũ không phải sửa | Tốc độ |

Với 4 tiến trình, các chức năng trước kẹt ở 1 lõi CPU đều tăng: xem danh sách +47%, chuyển tiền +29%, đăng nhập +63% (Hình 5a). Ngược lại, khi nhiều lệnh tranh khoá cùng một tài khoản, 60 kết nối DB cùng chờ thay vì 15 nên p95 tăng gần 3 lần (Hình 5b).

![Hình 5](images/hinh-dot-4-chuc-nang.png)

**Hình 5: Đợt 4, từng chức năng.** (a) Mức cao nhất. (b) p95 ở 50 người dùng; đỏ là chậm hơn. (c) CPU của API ở 100 người dùng: 1 tiến trình dừng ở 1 lõi, 4 tiến trình dùng được hơn 2 lõi.

Khi 10 chức năng chạy cùng lúc, kết quả đảo chiều. Bulkhead tính riêng từng tiến trình nên 4 tiến trình cho 4–8 phép bcrypt chạy cùng lúc thay vì 1–2. API chiếm hơn 3 lõi, PostgreSQL và k6 còn chưa tới 1 lõi, và nạp, rút, chuyển giảm mạnh (Hình 6).

![Hình 6](images/hinh-dot-4-toan-he-thong.png)

**Hình 6: Đợt 4, toàn hệ thống cùng lúc.** (a) Request thành công theo nhóm chức năng. (b) Nạp, rút, chuyển giảm khi số phép bcrypt chạy cùng lúc tăng.

Từ hai kết quả trên, nhóm đặt hai giả thuyết và đo thêm một lần (Hình 7): giữ tổng số phép bcrypt bằng đợt 3 bằng cách chạy 2 tiến trình, mỗi tiến trình 1 phép; và giảm pool mỗi tiến trình xuống 4 để bớt kết nối cùng chờ khoá. Giả thuyết đầu đúng: 2 tiến trình lấy được 90% phần tăng của 4 tiến trình ở xem danh sách, chuyển tiền +40%, và tải hỗn hợp nhanh hơn 1 tiến trình 7%. Pool 4 rút ngắn đuôi nhưng làm các request đọc chờ kết nối, nên không dùng. Mặc định trong `docker-compose.yml` vì vậy là 2 tiến trình, 1 phép bcrypt mỗi tiến trình ([02 §4.3](02-ket-qua-do.md#43-chọn-số-tiến-trình)).

![Hình 7](images/hinh-dot-4-so-tien-trinh.png)

**Hình 7: Chọn số tiến trình.** (a) Từng chức năng ở 100 người dùng. (b) p95 khi mọi người rút cùng một tài khoản: mọi cấu hình nhiều tiến trình đều dài đuôi hơn. (c) Toàn hệ thống: chỉ 2 tiến trình nhanh hơn 1 tiến trình ở mọi nhóm chức năng.

## 3. Phương pháp đo

Để so sánh công bằng, nhóm dùng lại nguyên setting đo của Phase 1 (Kaggle 4 vCPU; API, PostgreSQL và công cụ k6 chung một máy) và tự đo lại bản gốc làm mốc. Bản gốc đo lại lệch số của nhóm Phase 1 tối đa 2,4%, nên setting được dựng đúng ([02 §1](02-ket-qua-do.md#1-kiểm-tra-setting)).

Cùng với đó, nhóm triển khai hai cách đo bổ sung cho nhau:

| Cách đo | Đo gì | Trả lời câu hỏi |
| :--- | :--- | :--- |
| Theo từng chức năng (phần A, C) | Đăng nhập, xem danh sách, rút, chuyển tiền riêng lẻ, 1 đến 100 người dùng | Mỗi chức năng nhanh tới đâu, nghẽn ở đâu |
| Toàn hệ thống (phần B) | 10 chức năng chạy cùng lúc, 72 người dùng | Các chức năng giành CPU của nhau thế nào |

Mỗi cấu hình chạy 10 giây làm nóng, 60 giây đo, lặp 3 lần và lấy trung vị. Sau mỗi lượt, số dư được đối soát với sổ cái; 20 lệnh rút song song phải ra đúng 10 thành công và 10 bị từ chối. Máy Kaggle lệch tới 12% giữa các lần chạy, nên mỗi lần đo luôn có bản ngay trước đợt đang đo (Hình 8). Chi tiết ở [01-cach-do.md](01-cach-do.md).

![Hình 8](images/hinh-cac-lan-do.png)

**Hình 8: Sáu lần đo.** Mỗi hàng là một lần chạy trên Kaggle; chấm là phiên bản được đo. Chỉ so các phiên bản trên cùng một hàng.

## 4. Kiểm thử

Mỗi đợt đều thêm test cho đúng thay đổi của đợt đó, chạy trên PostgreSQL và Redis thật chứ không giả lập (Hình 9). Ví dụ: 5 lệnh rút cùng key gửi đồng thời chỉ trừ tiền một lần; mỗi lệnh chuyển có đúng một dòng nhật ký; hai request refresh cùng token chỉ một cái thành công; sai mật khẩu ở tiến trình A thì bị khoá ở tiến trình B. Bộ e2e chạy được cả trên cụm 2 tiến trình.

![Hình 9](images/hinh-kiem-thu.png)

**Hình 9: Số test qua theo đợt.** Ngoài ra kiểm tra hợp đồng Swagger đạt ở mọi đợt. Bản gốc có 1 integration test fail sẵn do lỗi kiểu `Decimal`, sửa ở đợt 1.

## 5. Hạn chế và hướng phát triển

Các cải tiến trên còn một số giới hạn. Nhóm xếp chúng theo cùng tiêu chí đã dùng để chọn việc cho từng đợt (mất tiền hoặc lộ dữ liệu trước, rồi chỗ nghẽn đã đo được, rồi việc nhỏ); chi tiết ở [03-huong-phat-trien.md](03-huong-phat-trien.md).

| Giới hạn | Hướng xử lý |
| :--- | :--- |
| Nhiều tiến trình làm p95 dài ra 1,5–2,8 lần khi nhiều lệnh cùng ghi vào một tài khoản | Xếp hàng lệnh ghi theo từng tài khoản trước khi vào DB |
| Bulkhead tính riêng từng tiến trình; đổi `API_WORKERS` phải tự chia lại `BCRYPT_MAX_CONCURRENT` | Bulkhead dùng chung qua Redis, hoặc tự chia theo số tiến trình |
| Số tiến trình tốt nhất chỉ đo trên máy 4 lõi chung DB | Đo lại khi tách DB, k6 ra máy riêng |
| Nhiều instance vượt giới hạn 97 kết nối PostgreSQL | PgBouncer |
| Redis 1 node, không lưu xuống đĩa | Redis Sentinel hoặc dịch vụ có sao lưu |
| Phân trang con trỏ chưa đo tải (dữ liệu đo chỉ có vài dòng mỗi tài khoản) | Đo với tài khoản có hàng nghìn giao dịch |

## 6. Cấu trúc tài liệu

Nên đọc theo thứ tự: README, rồi [01](01-cach-do.md) và [02](02-ket-qua-do.md), sau đó trang cải tiến cần xem.

| Trang | Nội dung |
| :--- | :--- |
| [01-cach-do.md](01-cach-do.md) | Chỉ số, setting, sáu lần đo |
| [02-ket-qua-do.md](02-ket-qua-do.md) | Kết quả đo theo từng đợt, đủ bảng số |
| [03-huong-phat-trien.md](03-huong-phat-trien.md) | Cách xếp thứ tự, việc tiếp theo |
| [cai-tien/](cai-tien/) | Mỗi cải tiến một trang: vấn đề, thiết kế, code, kiểm tra, giới hạn |
| [ket-qua/](ket-qua/), [notebooks/](notebooks/) | Số liệu và notebook đo trên Kaggle, mỗi lần đo một thư mục |
| [scripts/ve_hinh.py](scripts/ve_hinh.py) | Vẽ lại mọi hình từ `ket-qua/` |

Toàn bộ code nằm trên nhánh `main` của repo nhóm.
