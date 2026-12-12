# Kết quả đo

Cách đo: [01-cach-do.md](01-cach-do.md). Số liệu gốc: [ket-qua/](ket-qua/).

## 1. Lần đo

| Mục | Giá trị |
| :--- | :--- |
| Ngày | 2026-12-11, một session Kaggle, chạy 344 phút |
| Máy | Xeon 2.20 GHz, 4 vCPU, 32 GB; API + PostgreSQL + k6 chung máy |
| Phần mềm | Node 24.22.0, k6 1.3.0, PostgreSQL 15.20, `UV_THREADPOOL_SIZE=4` |
| Mỗi ô | 10 s khởi động + 60 s đo, 3 lần, lấy trung vị |
| Số lượt | 240 lượt đo từng chức năng (phần A + C), 21 lượt đo toàn hệ thống (phần B) |
| Kiểm tra | Sổ cái khớp ở mọi lượt; số dư phần B khớp; 20 lệnh rút song song: 10 thành công, 10 bị từ chối, số dư cuối 0 (cả 3 phiên bản) |

Phiên bản đo:

| Tên | Commit | Ghi chú |
| :--- | :--- | :--- |
| Bản gốc | `c347c92` | Code y hệt bản Phase 1 đã đo |
| Đợt 1 | `426620d` | bcrypt 10 vòng, pool 15, gộp SQL chuyển tiền, bulkhead, idempotency chuyển tiền |
| Đợt 2 | `e8c0e9a` | Thêm bảo mật + idempotency nạp/rút. Tắt giới hạn theo IP khi đo (lý do ở [01](01-cach-do.md)) |
| Đợt 2, tắt bulkhead | `e8c0e9a` | `BCRYPT_MAX_CONCURRENT=0`, chỉ đo login |

Đợt 1 và đợt 2 đo với mặc định bulkhead cũ: 2 phép bcrypt cùng lúc, hàng đợi 0.

## 2. Kiểm tra setting

Bản gốc đo lại so với số Phase 1 của nhóm trước:

![Đối chiếu Phase 1](images/ket-qua-doi-chieu-phase1.png)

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

## 3. Từng chức năng (phần A + C)

![RPS theo VU](images/ket-qua-rps-theo-vu.png)

![p95 theo VU](images/ket-qua-p95-theo-vu.png)

![CPU theo VU](images/ket-qua-cpu-theo-vu.png)

Đỉnh = RPS thành công cao nhất trong các mức 1–100 VU.

| Workload | Bản gốc | Đợt 1 | Đợt 2 | Đợt 2, tắt bulkhead | Nghẽn ở đâu |
| :--- | ---: | ---: | ---: | ---: | :--- |
| login, đỉnh | 11,3 | 22,1 | 22,0 | **43,0** | CPU bcrypt (≈390% = 4 lõi) |
| login 1 VU, p95 | 325 ms | 83 ms | 84 ms | 91 ms | |
| list, đỉnh | 423 | 437 | 428 | — | 1 luồng Node (CPU ≈105%) |
| debit, đỉnh | 97,1 | 96,7 | 98,8 | — | Khoá 1 dòng tài khoản (CPU chỉ ≈62%) |
| transfer, đỉnh | 146,3 | 144,9 | 139,4 | — | 1 luồng Node (CPU ≈100%) |
| transfer_hot, đỉnh | 66,8 | 70,5 | 70,2 | — | Khoá tài khoản đích |

### Login

| VU | Bản gốc | Đợt 2 (bulkhead 2, hàng đợi 0) | Đợt 2, tắt bulkhead |
| ---: | :--- | :--- | :--- |
| 1 | 2,47/s, p95 325 ms | 5,53/s, p95 84 ms | 5,48/s, p95 91 ms |
| 5 | 10,8/s, p95 401 ms | 19,1/s, 43% bị 503 | 26,2/s, p95 104 ms |
| 20 | 11,1/s, p95 1.813 ms | 22,0/s, 87% bị 503 | 41,3/s, p95 460 ms |
| 100 | 11,3/s, p95 8.822 ms | 17,7/s, 97% bị 503 | 43,0/s, p95 2.348 ms |

- bcrypt 12 → 10 vòng ([01](cai-tien/01-bcrypt-rounds.md)) là nguồn chính: 1 VU nhanh 2,2 lần, đỉnh gấp 3,8 lần khi tắt bulkhead.
- Bulkhead chặn ở 2 phép cùng lúc → đỉnh chỉ còn ≈22/s, phần dư trả 503 ngay. p95 của bản có bulkhead thấp vì request bị từ chối trả về nhanh, không có nghĩa là phục vụ được nhiều hơn.
- k6 là vòng kín: VU bị 503 chờ 0,1 s rồi gửi lại, nên tỉ lệ 503 cao hơn thực tế. Client thật đọc `Retry-After: 1` sẽ gửi lại thưa hơn.

### List, debit, transfer

Đợt 1 và đợt 2 **không** tăng đỉnh. Chênh ±5% nằm trong dao động giữa các lần đo.

| Workload | Điểm đáng chú ý |
| :--- | :--- |
| list | Không đổi. Đỉnh bị chặn bởi 1 luồng Node |
| debit | Không đổi. Mọi request khoá cùng 1 dòng → xếp hàng ở PostgreSQL, CPU còn dư |
| transfer | 1 VU: p95 26,6 → 20,2 ms (−24%) nhờ gộp SQL ([03](cai-tien/03-chuyen-tien-gop-sql.md)). 20 VU: p95 64,8 → 97,2 ms (+50%), RPS 144 → 135. Chưa rõ nguyên nhân; nghi pool 15 kết nối làm tăng tranh chấp CPU khi API đã kín 1 lõi |
| transfer_hot | Đỉnh +5%. 20 VU: p50 212 → 61 ms nhưng p95 277 → 668 ms: đa số nhanh hơn, phần đuôi chậm hơn |

### Đợt 2 có làm chậm không

So đợt 2 với đợt 1, cùng mức VU: list, debit, transfer, login lệch trong khoảng ±5%, không theo một chiều. Helmet, giới hạn body, khoá đăng nhập không làm chậm đáng kể. Giới hạn theo IP tắt khi đo nên chưa tính vào.

## 4. Toàn hệ thống cùng lúc (phần B)

10 chức năng chạy song song, 72 VU.

![Toàn hệ thống](images/ket-qua-toan-he-thong.png)

RPS thành công:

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

p95 (ms) của vài chức năng:

| Chức năng | Bản gốc | Tắt bulkhead | Hàng đợi 0 | Hàng đợi 4 |
| :--- | ---: | ---: | ---: | ---: |
| login | 3.167 | 781 | 236 | 453 |
| list_accounts | 365 | 252 | 112 | 108 |
| deposit | 1.269 | 1.971 | 1.185 | 1.090 |
| transfer | 1.235 | 1.800 | 1.482 | 1.243 |

- Tổng RPS: 127 → 239 (+88%).
- Tắt bulkhead: login nhiều nhất, nhưng bcrypt chiếm CPU → nạp/rút/chuyển **thấp hơn bản gốc** (17,3 so với 21,9), p95 nạp tiền gần 2 s.
- Bật bulkhead: CPU cho bcrypt bị giới hạn → các chức năng khác tăng 35–50%, p95 list giảm một nửa.
- Đợt 1 và đợt 2 cho số gần nhau ở mọi cấu hình (xem [CSV](ket-qua/summary-all-services.csv)).

## 5. Chốt mặc định bulkhead

| | Hàng đợi 0 (cũ) | Hàng đợi 4 (mới) |
| :--- | ---: | ---: |
| Tổng RPS phần B | 229,7 | **238,6** (+3,9%) |
| Login thành công | 13,6/s | **15,0/s** (+10%) |
| Login/register bị 503 | 7.495 | **6.188** (−17%) |
| p95 login | **236 ms** | 453 ms |

Chọn **2 phép cùng lúc + hàng đợi 4**: các chức năng khác không giảm, login thành công nhiều hơn, ít 503 hơn. Đổi lại p95 login tăng vì request chờ trong hàng đợi (tối đa 500 ms). Đã đổi mặc định `BCRYPT_MAX_QUEUE` 0 → 4 trong `env.schema.ts`, `app.config.ts`, `.env.example`, `docker-compose.yml`.

Khi chỉ có đăng nhập (phần A), bulkhead vẫn làm giảm login thành công (22/s so với 43/s). Hệ thống cần ưu tiên nhiều login → đặt `BCRYPT_MAX_CONCURRENT=0`.

## 6. Kết luận

| Mục tiêu | Kết quả |
| :--- | :--- |
| Login nhanh hơn | Có. 1 VU: p95 325 → 84 ms. Đỉnh 11 → 43/s khi tắt bulkhead |
| Hệ thống chịu tải hỗn hợp | Có. Tổng RPS +88%, p95 các chức năng đọc giảm ≈70% |
| Chuyển tiền nhanh hơn | Ở tải thấp (−24% p95). Đỉnh không đổi, tải cao p95 xấu hơn |
| Đúng tiền | Đúng ở mọi lượt, kể cả 20 lệnh rút song song |
| Đợt 2 không làm chậm | Đúng, lệch trong ±5% |

Giới hạn còn lại: list và transfer bị chặn ở 1 luồng Node (CPU ≈100% trong khi máy có 4 lõi). Muốn tăng đỉnh phải chạy nhiều tiến trình API (Node cluster hoặc nhiều instance), kéo theo cần đếm giới hạn và bulkhead dùng chung ([hướng phát triển](03-huong-phat-trien.md)).
