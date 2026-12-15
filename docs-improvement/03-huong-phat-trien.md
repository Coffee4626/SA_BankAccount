# Hướng phát triển tiếp theo

## 1. Cách xếp thứ tự

Theo thứ tự quan trọng:

1. **Mất tiền hoặc lộ dữ liệu** nếu không làm → làm trước.
2. **Số đo cho thấy đang là chỗ nghẽn** → làm trước việc chỉ "có thể nhanh hơn".
3. **Công sức nhỏ, rủi ro thấp** → làm sớm.
4. **Đổi API hoặc kiến trúc** → làm sau, cần thống nhất trước.

## 2. Việc tiếp theo

| Thứ tự | Việc | Mảng | Vì sao | Công sức |
| :---: | :--- | :--- | :--- | :---: |
| 1 | Chạy nhiều tiến trình API (Node cluster hoặc nhiều instance) | Chịu tải | list và transfer kín 1 lõi CPU (≈100%) trong khi máy có 4 lõi ([02 §6](02-ket-qua-do.md#6-kết-luận)) | Lớn, **đổi kiến trúc** |
| 2 | Giới hạn theo IP, khoá đăng nhập, bulkhead, danh sách phiên bị thu hồi dùng chung qua Redis | Chịu tải, bảo mật | Hiện giữ trong bộ nhớ từng tiến trình: 3 instance → giới hạn thực gấp 3, đăng xuất ở instance này instance khác chưa biết. Bắt buộc phải có trước khi làm việc 1 | Lớn, **đổi kiến trúc** |
| 3 | Phân trang lịch sử giao dịch bằng con trỏ (keyset) | Tốc độ | `OFFSET` + `COUNT(*)` chậm dần khi lịch sử dài. Chỉ đáng kể khi dữ liệu lớn | Vừa, **đổi API** |
| 4 | PgBouncer trước PostgreSQL | Chịu tải | Pool 15 mỗi instance → tối đa 6 instance (`max_connections` 100). Cần khi vượt 6 | Vừa |

Đã kiểm, không cần làm: **pool 10 hay 15**. Đo lại cho kết quả như nhau, p95 chuyển tiền tăng ở lần đo chính là dao động giữa các lần chạy ([04 §1](04-do-bo-sung.md#1-pool-10-và-15-kết-nối)).

Không cần làm: **CORS**. Nest không bật CORS mặc định, trình duyệt ở domain khác vốn đã không gọi được API.

## 3. Đợt 2 đã làm theo cách xếp này

Sau đợt 1, nhóm xếp hạng 12 việc theo tiêu chí ở §1. Hạng 1–8 đã làm ở đợt 2; hạng 9–12 nằm trong bảng §2.

| Hạng | Việc | Mảng | Chi tiết |
| :---: | :--- | :--- | :--- |
| 1 | Giới hạn `/auth/*` theo IP + khoá email sau nhiều lần sai | Bảo mật | [05](cai-tien/05-chong-do-mat-khau.md) |
| 2 | `Idempotency-Key` cho nạp/rút | Nghiệp vụ | [08](cai-tien/08-idempotency-nap-rut.md) |
| 3 | Băm lại hash bcrypt cũ khi đăng nhập | Bảo mật | [05](cai-tien/05-chong-do-mat-khau.md#3-băm-lại-hash-bcrypt-cũ) |
| 4 | Cố định thuật toán JWT (HS256) | Bảo mật | [05](cai-tien/05-chong-do-mat-khau.md#4-cố-định-thuật-toán-jwt) |
| 5 | Header bảo mật, body tối đa 16 KB, trả 413 thay vì 500 | Bảo mật | [06](cai-tien/06-header-va-body.md) |
| 6 | `Retry-After` cho `429` và `503` | Chịu tải | [06](cai-tien/06-header-va-body.md#3-retry-after-cho-429-và-503) |
| 7 | Kiểm tra `DB_POOL_MAX` lúc khởi động | Cấu hình | [06](cai-tien/06-header-va-body.md#4-kiểm-tra-db_pool_max-lúc-khởi-động) |
| 8 | Chốt mặc định bulkhead từ số đo: 2 phép cùng lúc, hàng đợi 4 | Chịu tải | [02 §5](02-ket-qua-do.md#5-chốt-mặc-định-bulkhead) |

## 4. Đợt 3 đã làm

Hai việc bảo mật còn lại của danh sách cũ (thứ tự 2, 3: mất tiền hoặc lộ dữ liệu nếu không làm), rồi sửa chi phí tốc độ chúng gây ra.

| Việc | Chi tiết |
| :--- | :--- |
| Nhật ký kiểm toán cho nạp/rút/chuyển | [09](cai-tien/09-nhat-ky-kiem-toan.md) |
| Refresh token, đăng xuất, thu hồi token | [10](cai-tien/10-refresh-token.md) |
| Ghi số dư, sổ cái, nhật ký trong 1 câu SQL. Đo: nhật ký làm debit đỉnh −11 đến −17%; gộp xong debit +45%, transfer +68% so với trước đợt 3 | [09](cai-tien/09-nhat-ky-kiem-toan.md), [04 §3](04-do-bo-sung.md#3-ghi-1-câu-sql) |
