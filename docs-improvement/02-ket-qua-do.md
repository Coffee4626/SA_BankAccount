# Kết quả đo

Trang này trình bày kết quả đo theo từng đợt cải tiến. Mọi số đo cùng setting Phase 1: Kaggle 4 vCPU; API, PostgreSQL và k6 chung máy; 10 s làm nóng, 60 s đo, 3 lần, lấy trung vị. Máy Kaggle lệch tới 12% giữa các lần chạy, nên mỗi bảng chỉ so các phiên bản **trong cùng một lần đo**. Cách đo và danh sách 6 lần đo ở [01-cach-do.md](01-cach-do.md); số liệu gốc ở [ket-qua/](ket-qua/).

Bảng dưới tóm tắt câu hỏi mà mỗi mục trả lời.

| § | Đợt | Câu hỏi | Trả lời ngắn |
| :---: | :--- | :--- | :--- |
| [1](#1-kiểm-tra-setting) | Bản gốc | Setting dựng lại có đúng Phase 1? | Đúng, bản gốc lệch tối đa 2,4% |
| [2](#2-đợt-1-và-đợt-2) | 1, 2 | Nhanh hơn ở đâu? | Login ×3,8; toàn hệ thống +88%. List, debit, transfer không đổi đỉnh |
| [3](#3-đợt-3) | 3 | Nhật ký kiểm toán tốn bao nhiêu, lấy lại được không? | Tốn 11–17%. Ghi 1 câu SQL: debit +45%, transfer +68% |
| [4](#4-đợt-4) | 4 | Nhiều tiến trình tăng được bao nhiêu? | Đo riêng: list +47%, transfer +29%. 4 tiến trình làm tải hỗn hợp chậm 10%; 2 tiến trình nhanh hơn 7%, chọn làm mặc định |
| [5](#5-kết-luận) | 1–4 | Tổng kết | |

Đỉnh = RPS thành công cao nhất trong các mức 1, 5, 20, 50, 100 VU. Mọi lượt: đối soát sổ cái khớp. Lần 1–5 có thêm phép thử 20 lệnh rút song song: luôn ra đúng 10 thành công, 10 bị từ chối.

## 1. Kiểm tra setting

Trước khi so các bản cải tiến, nhóm cần chắc rằng setting dựng lại cho ra cùng số với Phase 1. Lần đo 1 chạy lại bản gốc ở đúng các mức mà nhóm trước đã công bố (Hình 1).

![Hình 1](images/hinh-doi-chieu-phase1.png)

**Hình 1: Bản gốc đo lại so với số Phase 1.** Mọi điểm nằm trong ±3% quanh số của nhóm trước; bên phải là RPS của Phase 1 và của lần đo lại.

| Workload | VU | RPS Phase 1 | RPS đo lại | Lệch |
| :--- | ---: | ---: | ---: | ---: |
| login | 1 | 2,50 | 2,47 | −1,2% |
| login | 5 | 10,86 | 10,83 | −0,3% |
| login | 20 | 11,34 | 11,10 | −2,1% |
| list | 1 | 9,49 | 9,48 | −0,1% |
| list | 5 | 47,17 | 47,12 | −0,1% |
| list | 20 | 188,60 | 187,48 | −0,6% |
| debit | 1 | 8,88 | 8,73 | −1,7% |
| debit | 5 | 44,52 | 43,62 | −2,0% |
| debit | 20 | 99,44 | 97,09 | −2,4% |

Lệch tối đa 2,4% → setting dựng đúng. Các so sánh dưới đây dùng **bản gốc đo lại**, không dùng số Phase 1.

## 2. Đợt 1 và đợt 2

Đợt 1 nhắm vào tốc độ đăng nhập và chịu tải, đợt 2 thêm bảo mật. Hai đợt được đo chung trong lần đo 1, cùng bản gốc, theo cả hai cách: từng chức năng (§2.1) và toàn hệ thống (§2.2). Hai mục sau trả lời hai câu hỏi phát sinh: chọn mặc định bulkhead (§2.3) và p95 chuyển tiền tăng có phải do pool (§2.4).

Lần đo 1: bản gốc `c347c92`, đợt 1 `fd35e1e`, đợt 2 `190dc12`, đợt 2 tắt bulkhead. 240 lượt từng chức năng, 21 lượt toàn hệ thống, 344 phút. Đợt 1, 2 đo với mặc định bulkhead lúc đó: 2 phép bcrypt cùng lúc, hàng đợi 0. Đợt 2 tắt giới hạn theo IP khi đo (lý do ở [01](01-cach-do.md#2-setting)).

### 2.1 Từng chức năng

Mỗi chức năng được đo riêng ở 1 đến 100 người dùng. Kết quả chia làm hai nhóm rõ rệt: đăng nhập nhanh hơn nhiều, còn các chức năng khác giữ nguyên mức cao nhất. Bảng dưới gom mức cao nhất và chỗ nghẽn của từng chức năng.

| Workload | Bản gốc | Đợt 1 | Đợt 2 | Đợt 2, tắt bulkhead | Nghẽn ở đâu |
| :--- | ---: | ---: | ---: | ---: | :--- |
| login, đỉnh | 11,3 | 22,1 | 22,0 | **43,0** | CPU bcrypt (≈390% = 4 lõi) |
| login 1 VU, p95 | 325 ms | 83 ms | 84 ms | 91 ms | |
| list, đỉnh | 423 | 437 | 428 | | 1 luồng Node (CPU ≈105%) |
| debit, đỉnh | 97,1 | 96,7 | 98,8 | | Khoá 1 dòng tài khoản (CPU chỉ ≈62%) |
| transfer, đỉnh | 146,3 | 144,9 | 139,4 | | 1 luồng Node (CPU ≈100%) |
| transfer_hot, đỉnh | 66,8 | 70,5 | 70,2 | | Khoá tài khoản đích |

**Đăng nhập.** Hình 2 cho thấy hai tác động tách biệt: hạ bcrypt làm mỗi lần đăng nhập nhanh hơn (b), còn bulkhead quyết định có bao nhiêu lần được phục vụ cùng lúc (a).

![Hình 2](images/hinh-dot-1-dang-nhap.png)

**Hình 2: Đăng nhập.** (a) Request thành công mỗi giây. Tắt bulkhead, đợt 2 đạt 43/s; bật bulkhead, phần dư bị trả `503` ngay. (b) p95 khi một người đăng nhập.

Bảng dưới cho số đầy đủ theo số người dùng.

| VU | Bản gốc | Đợt 2 (bulkhead 2, hàng đợi 0) | Đợt 2, tắt bulkhead |
| ---: | :--- | :--- | :--- |
| 1 | 2,47/s, p95 325 ms | 5,53/s, p95 84 ms | 5,48/s, p95 91 ms |
| 5 | 10,8/s, p95 401 ms | 19,1/s, 43% bị 503 | 26,2/s, p95 104 ms |
| 20 | 11,1/s, p95 1.813 ms | 22,0/s, 87% bị 503 | 41,3/s, p95 460 ms |
| 100 | 11,3/s, p95 8.822 ms | 17,7/s, 97% bị 503 | 43,0/s, p95 2.348 ms |

- bcrypt 12 → 10 vòng ([01](cai-tien/01-bcrypt-rounds.md)) là nguồn chính: 1 VU nhanh 2,2 lần, đỉnh gấp 3,8 lần khi tắt bulkhead.
- Bulkhead chặn ở 2 phép cùng lúc → đỉnh chỉ còn ≈22/s, phần dư trả 503 ngay. p95 của bản có bulkhead thấp vì request bị từ chối trả về nhanh, không có nghĩa là phục vụ được nhiều hơn.
- k6 là vòng kín: VU bị 503 chờ 0,1 s rồi gửi lại, nên tỉ lệ 503 cao hơn thực tế. Client thật đọc `Retry-After: 1` sẽ gửi lại thưa hơn.

**Xem danh sách, rút, chuyển tiền.** Đợt 1 và đợt 2 **không** tăng mức cao nhất; chênh ±5% nằm trong dao động giữa các lượt. Hình 3b chỉ ra lý do: API là một tiến trình Node nên dừng ở khoảng 100% CPU (1 lõi) dù máy có 4 lõi. Rút cùng một tài khoản dừng ở 62% CPU vì nghẽn ở khoá dòng trong PostgreSQL.

![Hình 3](images/hinh-dot-1-chuc-nang.png)

**Hình 3: Các chức năng không phải đăng nhập.** (a) Mức cao nhất của ba phiên bản gần như trùng nhau. (b) CPU của API ở 100 người dùng, đợt 2; vạch đỏ là 1 lõi.

| Workload | Điểm đáng chú ý |
| :--- | :--- |
| list | Đỉnh bị chặn bởi 1 luồng Node |
| debit | Mọi request khoá cùng 1 dòng → xếp hàng ở PostgreSQL, CPU còn dư |
| transfer | 1 VU: p95 26,6 → 20,2 ms (−24%) nhờ gộp SQL ([03](cai-tien/03-chuyen-tien-gop-sql.md)). 20 VU: p95 64,8 → 97,2 ms, là dao động (xem §2.4) |
| transfer_hot | Đỉnh +5%. 20 VU: p50 212 → 61 ms nhưng p95 277 → 668 ms |

**Đợt 2 có làm chậm không:** so với đợt 1, cùng mức VU, list, debit, transfer, login lệch trong ±5%, không theo một chiều. Helmet, giới hạn body, khoá đăng nhập không làm chậm đáng kể.

### 2.2 Toàn hệ thống cùng lúc

Đo từng chức năng không cho thấy các chức năng giành CPU của nhau. Vì vậy nhóm chạy 10 chức năng song song với 72 người dùng ([01](01-cach-do.md)) và so bốn cấu hình bulkhead (Hình 4).

![Hình 4](images/hinh-dot-1-toan-he-thong.png)

**Hình 4: Toàn hệ thống cùng lúc.** (a) Request thành công mỗi giây của từng chức năng, bản gốc so với đợt 2 (bulkhead 2, hàng đợi 4); thang log. (b) Tổng theo cấu hình bulkhead.

Bảng dưới là số đầy đủ, request thành công mỗi giây:

| Chức năng | Bản gốc | Đợt 2, tắt bulkhead | Đợt 2, bulkhead 2 + hàng đợi 0 | Đợt 2, bulkhead 2 + hàng đợi 4 |
| :--- | ---: | ---: | ---: | ---: |
| login | 7,6 | **27,5** | 13,6 | 15,0 |
| register | 0,8 | 3,5 | 3,2 | 3,7 |
| list_accounts | 64,7 | 88,8 | 122,2 | **126,2** |
| account_detail | 16,5 | 22,6 | 31,1 | **32,1** |
| list_transactions | 10,4 | 16,4 | 24,4 | **25,5** |
| deposit + withdraw + transfer | 21,9 | 17,3 | 25,2 | **25,8** |
| open + close account | 5,3 | 7,1 | 10,1 | **10,4** |
| **Tổng** | **127,1** | 183,2 | 229,7 | **238,6** |
| CPU API | 343% | 334% | 241% | 254% |
| Login/register bị 503 (60 s) | 0 | 0 | 7.495 | 6.188 |

p95 (ms):

| Chức năng | Bản gốc | Tắt bulkhead | Hàng đợi 0 | Hàng đợi 4 |
| :--- | ---: | ---: | ---: | ---: |
| login | 3.167 | 781 | 236 | 453 |
| list_accounts | 365 | 252 | 112 | 108 |
| deposit | 1.269 | 1.971 | 1.185 | 1.090 |
| transfer | 1.235 | 1.800 | 1.482 | 1.243 |

- Tổng RPS: 127 → 239 (+88%).
- Tắt bulkhead: login nhiều nhất, nhưng bcrypt chiếm CPU → nạp/rút/chuyển **thấp hơn bản gốc** (17,3 so với 21,9), p95 nạp tiền gần 2 s.
- Bật bulkhead: CPU cho bcrypt bị giới hạn → các chức năng khác tăng 35–50%, p95 list giảm một nửa.
- Đợt 1 và đợt 2 cho số gần nhau ở mọi cấu hình ([CSV](ket-qua/dot-1-2/summary-all-services.csv)).

### 2.3 Chốt mặc định bulkhead

Lần đo 1 thử hai độ dài hàng đợi cho bulkhead. Bảng dưới so hai cấu hình trên tải toàn hệ thống.

| | Hàng đợi 0 (cũ) | Hàng đợi 4 (mới) |
| :--- | ---: | ---: |
| Tổng RPS toàn hệ thống | 229,7 | **238,6** (+3,9%) |
| Login thành công | 13,6/s | **15,0/s** (+10%) |
| Login/register bị 503 | 7.495 | **6.188** (−17%) |
| p95 login | **236 ms** | 453 ms |

Chọn **2 phép cùng lúc + hàng đợi 4**: các chức năng khác không giảm, login thành công nhiều hơn, ít 503 hơn. Đổi lại p95 login tăng vì request chờ trong hàng đợi (tối đa 500 ms). Đã đổi mặc định `BCRYPT_MAX_QUEUE` 0 → 4 trong `env.schema.ts`, `app.config.ts`, `.env.example`, `docker-compose.yml`.

Khi chỉ có đăng nhập, bulkhead vẫn làm giảm login thành công (22/s so với 43/s). Hệ thống cần ưu tiên nhiều login → đặt `BCRYPT_MAX_CONCURRENT=0`.

### 2.4 p95 chuyển tiền ở 20 VU có phải do pool?

Ở §2.1, p95 chuyển tiền ở 20 người dùng tăng sau đợt 1. Nghi ngờ đầu tiên là pool kết nối tăng từ 10 lên 15, nên lần đo 2 chạy bản gốc và hết đợt 2 (`c453085`) với cả hai giá trị (Hình 5).

![Hình 5](images/hinh-pool-10-15.png)

**Hình 5: Pool 10 so với pool 15.** Hai giá trị pool cho số gần như nhau; bản cải tiến tốt hơn bản gốc ở cả hai.

| Chỉ số | Bản gốc | Pool 10 | Pool 15 |
| :--- | ---: | ---: | ---: |
| transfer, 20 VU, p95 | 31,8 ms | 26,0 ms | 26,3 ms |
| transfer, đỉnh | 205,9 | 214,4 | 212,4 |
| transfer_hot, 20 VU, p95 | 303,5 ms | 193,1 ms | 186,5 ms |
| transfer_hot, đỉnh | 108,3 | 121,8 | 122,2 |

- Pool 10 và 15 lệch dưới 4%. Pool **không** phải nguyên nhân. Giữ 15.
- Lần này bản cải tiến tốt hơn bản gốc ở mọi mức: transfer_hot p95 ở 20 VU −36%, đỉnh +12%. Mức tăng p95 ở §2.1 không lặp lại → dao động giữa các lần chạy.
- Cùng commit `c453085`, đỉnh transfer là 212 ở lần đo này và 187 ở lần đo 3. Đây là lý do chỉ so phiên bản trong cùng một lần đo.

## 3. Đợt 3

Đợt 3 thêm nhật ký kiểm toán ([09](cai-tien/09-nhat-ky-kiem-toan.md)) và phiên đăng nhập ([10](cai-tien/10-refresh-token.md)). Hai việc này thêm thao tác ghi vào mỗi lệnh tiền, nên nhóm đo hai lần: lần đầu đo chi phí của bản đầu (§3.1), lần sau đo bản sửa (§3.2). Hình 6 tóm tắt cả hai.

![Hình 6](images/hinh-dot-3.png)

**Hình 6: Chi phí nhật ký và cách sửa (lần đo 4).** (a) Mức cao nhất: bản đầu chậm 8–11%, bản ghi 1 câu SQL vượt bản trước đợt 3. (b) p95 khi mọi người rút cùng một tài khoản, thang log.

### 3.1 Chi phí bản đầu

Lần đo 3 so bản đầu với bản ngay trước đợt 3. Lần đo 3: hết đợt 2 `c453085`, đợt 3 bản đầu `b67eb4d` (nhật ký ghi bằng câu `INSERT` riêng).

| Chỉ số | Hết đợt 2 | Đợt 3 bản đầu | Thay đổi |
| :--- | ---: | ---: | ---: |
| debit (rút cùng 1 tài khoản), đỉnh | 135,6 | 112,2 | **−17%** |
| debit, 20 VU, p95 | 144,0 ms | 357,9 ms | ×2,5 |
| transfer, đỉnh | 187,1 | 167,1 | −11% |
| transfer, 20 VU, p95 | 33,4 ms | 43,3 ms | +30% |
| login, 1 VU, p95 | 74,5 ms | 81,0 ms | +6,5 ms |
| login, đỉnh (bulkhead bật) | 28,2 | 27,4 | −3% |

- **debit, transfer:** câu `INSERT` nhật ký chạy sau khi đã khoá dòng tài khoản, khoá giữ đến lúc commit → mỗi lệnh giữ khoá lâu thêm 1 lượt gửi/nhận với DB. Rút cùng 1 tài khoản xếp hàng chờ khoá nên chịu nặng nhất.
- **login:** thêm 1 câu tạo phiên + refresh token (~6 ms), không đáng kể so với bcrypt.

### 3.2 Ghi 1 câu SQL

Cách sửa là ghi số dư, sổ cái và nhật ký trong **1 câu SQL** (CTE), để khoá chỉ giữ trong một lượt gửi/nhận với DB. Lần đo 4 chạy lại cả ba phiên bản: hết đợt 2, đợt 3 bản đầu, hết đợt 3 `1a9386c`.

| Chỉ số | Hết đợt 2 | Đợt 3 bản đầu | Hết đợt 3 | Hết đợt 3 so với hết đợt 2 |
| :--- | ---: | ---: | ---: | ---: |
| debit, đỉnh | 123,8 | 110,4 | **179,5** | **+45%** |
| debit, 20 VU, p95 | 298,4 ms | 377,1 ms | **19,9 ms** | ÷15 |
| debit, 100 VU, p95 | 795,3 ms | 894,6 ms | 538,0 ms | −32% |
| transfer, đỉnh | 168,1 | 155,2 | **282,0** | **+68%** |
| transfer, 20 VU, p95 | 41,2 ms | 52,2 ms | 26,6 ms | −35% |
| transfer, 100 VU, p95 | 540,1 ms | 628,4 ms | 321,4 ms | −40% |
| transfer, 20 VU, CPU API | 98% | 102% | 65% | |

- Bản đầu so với hết đợt 2 lặp lại §3.1: debit −11%, transfer −8% ở đỉnh.
- Gộp 1 câu không chỉ lấy lại phần mất mà **vượt** hết đợt 2. Trước đó rút tiền là 2 câu sau khi khoá, chuyển tiền 4 câu. Giờ còn 1.
- **debit:** khoá ngắn hơn → hàng chờ ngắn hơn. Ở 20 VU hàng gần như biến mất (p95 298 → 20 ms).
- **transfer:** trước kín 1 lõi CPU. Ít câu hơn → Prisma và driver làm ít việc hơn mỗi request → CPU còn 65% ở 20 VU, đỉnh +68%.

## 4. Đợt 4

Đợt 4 chạy API nhiều tiến trình, trạng thái bảo mật dùng chung qua Redis ([11](cai-tien/11-nhieu-tien-trinh-redis.md)). Mục tiêu là bỏ giới hạn 1 lõi thấy ở §2.1. Nhóm đo theo cả hai cách: từng chức năng (§4.1) và toàn hệ thống (§4.2). Hai kết quả ngược nhau, nên lần đo thứ 6 được thêm để chọn số tiến trình (§4.3). CPU, RAM API là tổng tiến trình chính và mọi tiến trình con (100% = 1 lõi).

### 4.1 Từng chức năng

Lần đo 5: bản gốc `c347c92`, hết đợt 3 `1a9386c` (1 tiến trình), đợt 4 `f7856fc` với `API_WORKERS=4`. 225 lượt từng chức năng, 15 lượt toàn hệ thống, 318 phút. Hình 7 tóm tắt; bảng dưới cho số đầy đủ.

![Hình 7](images/hinh-dot-4-chuc-nang.png)

**Hình 7: Đợt 4, từng chức năng.** (a) Mức cao nhất, thang log. (b) p95 ở 50 người dùng; đỏ là chậm hơn. (c) CPU của API ở 100 người dùng.

| Chức năng | Chỉ số | Bản gốc | Hết đợt 3 | Đợt 4, 4 tiến trình | So với hết đợt 3 |
| :--- | :--- | ---: | ---: | ---: | ---: |
| list | đỉnh | 534,8 | 514,0 | **758,0** | **+47%** |
| | 100 VU, p95 | 106 ms | 116 ms | 75 ms | −35% |
| | 100 VU, CPU API | 106% | 106% | 230% | |
| transfer | đỉnh | 171,5 | 294,0 | **378,9** | **+29%** |
| | 50 VU, p95 | 219 ms | 97 ms | 78 ms | −20% |
| | 100 VU, CPU API | 104% | 104% | 199% | |
| login | đỉnh | 8,6 | 19,2 | **31,2** | **+63%** |
| | 20 VU, bị `503` | 0% | 86% | 14% | |
| debit | đỉnh | 125,5 | 178,6 | 187,0 | +5% |
| | 50 VU, p95 | 362 ms | 213 ms | **653 ms** | ×3,1 |
| transfer_hot | đỉnh | 82,5 | 134,0 | 145,9 | +9% |
| | 50 VU, p95 | 580 ms | 323 ms | **926 ms** | ×2,9 |
| RAM API | tối đa | 0,45 GiB | 0,42 GiB | 1,6 GiB | ×3,8 |

1, 5, 20 VU: p95 của hết đợt 3 và đợt 4 lệch nhau dưới 3 ms ở list, debit, transfer.

- **Nghẽn ở CPU Node thì tăng.** list và transfer trước kẹt ở ≈100% CPU. 4 tiến trình dùng được 2–2,3 lõi; phần còn lại của máy là PostgreSQL và k6.
- **login** tăng vì 4 tiến trình × bulkhead 2 = 8 phép bcrypt cùng lúc (trước là 2). Ít `503` hơn, nhưng chiếm nhiều CPU hơn.
- **Nghẽn ở khoá dòng thì không tăng, đuôi p95 xấu đi.** debit, transfer_hot xếp hàng chờ khoá 1 dòng tài khoản. 4 × pool 15 = 60 kết nối cùng chờ thay vì 15 → hàng dài hơn, thứ tự kém đều: p50 giảm nhưng p95 ×3.

### 4.2 Toàn hệ thống cùng lúc

Cùng lần đo 5. Đợt 4 tính bulkhead riêng từng tiến trình, nên đo 2 cấu hình: mặc định (2 phép, hàng đợi 4) và 1 phép, hàng đợi 2. Kết quả ngược với §4.1 (Hình 8).

![Hình 8](images/hinh-dot-4-toan-he-thong.png)

**Hình 8: Đợt 4, toàn hệ thống cùng lúc.** (a) Request thành công mỗi giây theo nhóm chức năng. (b) Nạp, rút, chuyển giảm khi tổng số phép bcrypt chạy cùng lúc tăng.

| Chức năng (thành công/giây) | Bản gốc | Hết đợt 3, bulkhead 2 | Hết đợt 3, bulkhead 1 | Đợt 4, bulkhead 2 | Đợt 4, bulkhead 1 |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Số phép bcrypt cùng lúc | không giới hạn | 2 | 1 | 8 | 4 |
| list_accounts | 72,0 | 140,6 | **156,6** | 120,1 | 140,3 |
| account_detail | 18,3 | 35,5 | **39,7** | 30,5 | 36,6 |
| list_transactions | 11,7 | 30,3 | **35,8** | 27,6 | 31,8 |
| deposit | 8,2 | 15,9 | **18,1** | 5,7 | 11,1 |
| withdraw | 8,3 | 16,0 | **18,1** | 5,8 | 11,4 |
| transfer | 7,9 | 12,2 | **16,2** | 5,1 | 7,1 |
| login | 5,9 | 11,0 | 5,6 | **16,1** | 12,1 |
| register | 0,6 | 3,2 | 2,5 | 3,5 | **3,8** |
| CPU API | 353% | 254% | 192% | 328% | 312% |

- Trên máy 4 lõi chung API, PostgreSQL, k6: **4 tiến trình làm tải hỗn hợp chậm đi**. Nạp, rút, chuyển giảm 37–65% so với hết đợt 3 cùng cấu hình bulkhead.
- Nguyên nhân chính: nhiều phép bcrypt chạy cùng lúc hơn (4–8 thay vì 1–2). API chiếm 3,1–3,3 lõi, PostgreSQL và k6 còn chưa tới 1 lõi; nạp/rút/chuyển chờ DB nên chịu nặng nhất. login tăng nhờ lấy CPU của các chức năng khác.
- Giảm bulkhead xuống 1 phép mỗi tiến trình đỡ được một nửa, nhưng vẫn kém hết đợt 3. Với 4 tiến trình, tổng không xuống dưới 4.

### 4.3 Chọn số tiến trình

Lần đo 6 kiểm 2 giả thuyết từ §4.1, §4.2: (1) 2 tiến trình × 1 phép bcrypt = tổng 2, bằng hết đợt 3; (2) pool 4 mỗi tiến trình (tổng 16, gần 15 của hết đợt 3) bỏ được đuôi p95 khi tranh khoá.

Bảng dưới lấy ở 100 người dùng cho từng chức năng (Hình 9a, 9b) và cấu hình bulkhead 1 phép mỗi tiến trình cho toàn hệ thống (Hình 9c). Lần đo 6: hết đợt 3 `1a9386c` (1 tiến trình), đợt 4 `f7856fc` với 2 tiến trình, 4 tiến trình, 4 tiến trình pool 4. 72 lượt từng chức năng, 12 lượt toàn hệ thống, 112 phút; đối soát sổ cái khớp ở mọi lượt.

![Hình 9](images/hinh-dot-4-so-tien-trinh.png)

**Hình 9: Chọn số tiến trình (lần đo 6).** (a) Từng chức năng ở 100 người dùng: 2 tiến trình đã lấy gần hết phần tăng của 4. (b) p95 khi mọi người rút cùng một tài khoản: mọi cấu hình nhiều tiến trình đều dài đuôi hơn 1 tiến trình. (c) Toàn hệ thống: chỉ 2 tiến trình nhanh hơn 1 tiến trình ở cả nạp/rút/chuyển lẫn đọc.

| Chỉ số | 1 tiến trình | 2 tiến trình | 4 tiến trình | 4 tiến trình, pool 4 |
| :--- | ---: | ---: | ---: | ---: |
| Tổng kết nối DB | 15 | 30 | 60 | 16 |
| Phép bcrypt cùng lúc (toàn hệ thống) | 1 | 2 | 4 | 4 |
| list, 100 VU | 501 | 747 (+49%) | **772** (+54%) | 758 (+51%) |
| transfer, 100 VU | 281 | **394** (+40%) | 369 (+31%) | 373 (+33%) |
| debit, 100 VU | 162 | **177** (+9%) | 158 (−2%) | 165 (+2%) |
| debit, 50 VU, p95 | **240 ms** | 670 ms | 708 ms | 455 ms |
| debit, 100 VU, p95 | **631 ms** | 915 ms | 1.392 ms | 823 ms |
| Toàn hệ thống: nạp + rút + chuyển | 46,6 | **49,9** (+7%) | 26,5 (−43%) | 37,6 (−19%) |
| Toàn hệ thống: đọc (3 loại) | 225,0 | **236,1** (+5%) | 206,0 (−8%) | 174,5 (−22%) |
| Toàn hệ thống: đăng nhập + đăng ký | 10,9 | 17,2 | 20,6 | **22,0** |
| Toàn hệ thống: tổng | 295,7 | **316,9** (+7%) | 265,6 (−10%) | 246,5 (−17%) |
| CPU API (toàn hệ thống) | 189% | 276% | 309% | 313% |

- **Giả thuyết 1 đúng.** 2 tiến trình với 1 phép bcrypt mỗi tiến trình giữ tổng số phép băm bằng hết đợt 3, nên tải hỗn hợp không còn bị bcrypt lấn CPU: mọi nhóm chức năng đều bằng hoặc hơn 1 tiến trình. Riêng từng chức năng, 2 tiến trình đã lấy 90% phần tăng của 4 tiến trình ở xem danh sách và vượt 4 tiến trình ở chuyển tiền.
- **4 tiến trình lặp lại kết quả lần đo 5.** Nạp, rút, chuyển giảm 43% so với 1 tiến trình (lần 5: −43% cùng cấu hình bulkhead). Hai lần đo độc lập cho cùng kết luận.
- **Giả thuyết 2 chỉ đúng một nửa.** Pool 4 làm đuôi p95 khi tranh khoá ngắn hơn 4 tiến trình pool 15 (455 so với 708 ms ở 50 VU), nhưng vẫn dài gần gấp đôi 1 tiến trình. Đổi lại, các request đọc phải chờ kết nối nên đọc giảm 22%. Không dùng.
- **Đuôi khi tranh khoá là giới hạn còn lại.** Mọi cấu hình nhiều tiến trình đều làm p95 rút cùng một tài khoản dài ra (×1,5 đến ×2,8). Mức cao nhất không giảm, nhưng thứ tự phục vụ kém đều hơn. Hướng xử lý ở [03 §2](03-huong-phat-trien.md#2-việc-tiếp-theo).

**Chọn 2 tiến trình, mỗi tiến trình 1 phép bcrypt, hàng đợi 2.** `docker-compose.yml` đổi mặc định `API_WORKERS` 4 → 2, `BCRYPT_MAX_CONCURRENT` 2 → 1, `BCRYPT_MAX_QUEUE` 4 → 2. Chạy 1 tiến trình (`.env.example`) giữ nguyên 2 phép, hàng đợi 4. Kết luận này đúng cho máy 4 lõi dùng chung với PostgreSQL; máy nhiều lõi hơn hoặc DB tách riêng cần đo lại.

### 4.4 Phân trang lịch sử bằng con trỏ

Đo riêng, khác setting các lần trên: 1 tài khoản 100.000 giao dịch, ngay trước cải tiến `71d9f2e` và sau `4a74978`, 20 s đo, 3 lần, lấy trung vị. 0% lỗi.

![Hình 10](images/hinh-phan-trang.png)

**Hình 10: Phân trang trước và sau, theo độ sâu của trang.** (a) Request mỗi giây ở 20 VU. (b) p95 ở 20 VU. (c) Thời gian 1 câu SQL lấy trang.

| Số dòng đứng trước trang | 20 | 10.000 | 50.000 | 99.960 |
| :--- | ---: | ---: | ---: | ---: |
| RPS, `?page=N` (trước) | 130,7 | 92,1 | 40,4 | 11,0 |
| RPS, con trỏ (sau) | **184,8** | **174,2** | **101,9** | **56,1** |
| p95 ms, `?page=N` (trước) | 98 | 158 | 448 | 2.137 |
| p95 ms, con trỏ (sau) | **12** | **23** | **147** | **311** |

Con trỏ nhanh hơn ở mọi độ sâu nhưng vẫn chậm dần, vì SQL do Prisma sinh ra đọc rồi bỏ mọi dòng đứng trước ([12](cai-tien/12-phan-trang-con-tro.md#đo-tải)).

## 5. Kết luận

Bảng dưới đối chiếu mục tiêu của từng đợt với kết quả đo.

| Đợt | Mục tiêu | Kết quả |
| :--- | :--- | :--- |
| 1 | Login nhanh hơn | Có. 1 VU: p95 325 → 84 ms. Đỉnh 11 → 43/s khi tắt bulkhead |
| 1, 2 | Chịu tải hỗn hợp | Có. Tổng RPS +88%, p95 các chức năng đọc giảm ≈70% |
| 1 | Chuyển tiền nhanh hơn | Ở tải thấp (−24% p95). Đỉnh không đổi vì kẹt 1 lõi CPU |
| 2 | Bảo mật không làm chậm | Đúng, lệch trong ±5% |
| 3 | Nhật ký kiểm toán không làm chậm | Bản đầu chậm 11–17%. Ghi 1 câu SQL: debit +45%, transfer +68% so với trước đợt 3 |
| 4 | Dùng hết 4 lõi | Có, với 2 tiến trình: từng chức năng +40–49%, tải hỗn hợp +7%. 4 tiến trình chậm hơn khi tải hỗn hợp. Đuôi p95 khi tranh khoá 1 tài khoản dài ra |
| 1–4 | Đúng tiền | Số dư khớp sổ cái ở mọi lượt của cả 6 lần đo. 20 lệnh rút song song ra đúng 10 thành công ở lần 1–5 (lần 6 không chạy phần này) |
