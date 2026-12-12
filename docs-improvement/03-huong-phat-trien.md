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
| 1 | Tìm nguyên nhân p95 chuyển tiền tăng ở 20 VU | Tốc độ | Đo lại thấy transfer 65 → 97 ms, transfer_hot 277 → 668 ms ([02](02-ket-qua-do.md#list-debit-transfer)). Nghi pool 15 kết nối. Cách kiểm: đo transfer với `DB_POOL_MAX` 10 và 15 trên cùng bản | Nhỏ |
| 2 | Refresh token, thu hồi token | Bảo mật | Token sống 60 phút, lộ là không thu hồi được, đăng xuất không có tác dụng | Lớn |
| 3 | Nhật ký kiểm toán (audit log) cho giao dịch tiền | Bảo mật | Chưa truy vết được ai làm gì, từ IP nào | Vừa |
| 4 | Chạy nhiều tiến trình API (Node cluster hoặc nhiều instance) | Chịu tải | list và transfer kín 1 lõi CPU (≈100%) trong khi máy có 4 lõi ([02 §6](02-ket-qua-do.md#6-kết-luận)) | Lớn, **đổi kiến trúc** |
| 5 | Giới hạn theo IP, khoá đăng nhập, bulkhead dùng chung qua Redis | Chịu tải, bảo mật | Hiện đếm trong bộ nhớ từng tiến trình: 3 instance → giới hạn thực gấp 3. Bắt buộc phải có trước khi làm việc 4 | Lớn, **đổi kiến trúc** |
| 6 | Phân trang lịch sử giao dịch bằng con trỏ (keyset) | Tốc độ | `OFFSET` + `COUNT(*)` chậm dần khi lịch sử dài. Chỉ đáng kể khi dữ liệu lớn | Vừa, **đổi API** |
| 7 | PgBouncer trước PostgreSQL | Chịu tải | Pool 15 mỗi instance → tối đa 6 instance (`max_connections` 100). Cần khi vượt 6 | Vừa |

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
