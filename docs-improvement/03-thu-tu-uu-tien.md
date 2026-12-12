# Thứ tự ưu tiên các cải tiến tiếp theo

Xếp sau đợt 1 (gộp PR #1–#5, #7). Tiêu chí, theo thứ tự quan trọng:

1. **Mất tiền hoặc lộ dữ liệu** nếu không làm → ưu tiên cao nhất.
2. **Công sức nhỏ, rủi ro thấp** → làm sớm.
3. **Đổi API hoặc kiến trúc** → làm sau, cần thống nhất trước.

| Hạng | Cải tiến | Loại | Vì sao xếp ở đây | Công sức | Trạng thái |
| :---: | :--- | :--- | :--- | :---: | :--- |
| 1 | Giới hạn tần suất `/auth/*` theo IP + khoá email sau nhiều lần sai | Bảo mật | Hiện dò mật khẩu không giới hạn | Nhỏ | **Xong** — [07](cai-tien/07-chong-do-mat-khau.md) |
| 2 | `Idempotency-Key` cho nạp/rút | Nghiệp vụ | Client gửi lại → nạp/rút hai lần, lệch tiền | Vừa (có migration) | **Xong** — [08](cai-tien/08-idempotency-nap-rut.md) |
| 3 | Băm lại hash bcrypt cũ khi đăng nhập | Bảo mật | Tài khoản hash 12 vòng vẫn lộ qua thời gian phản hồi | Nhỏ | **Xong** — [07](cai-tien/07-chong-do-mat-khau.md) |
| 4 | Cố định thuật toán JWT (HS256) | Bảo mật | Phòng token tự chọn thuật toán | Rất nhỏ | **Xong** — [07](cai-tien/07-chong-do-mat-khau.md) |
| 5 | Header bảo mật (helmet), giới hạn body 16 KB, trả 413 thay vì 500 | Bảo mật | Body > 100 KB đang trả 500; lộ `X-Powered-By` | Nhỏ | **Xong** — [09](cai-tien/09-header-va-body.md) |
| 6 | `Retry-After` cho `429` và `503` | Chịu tải | Client biết bao lâu thì thử lại | Rất nhỏ | **Xong** — [09](cai-tien/09-header-va-body.md) |
| 7 | Kiểm tra `DB_POOL_MAX` lúc khởi động | Cấu hình | Giá trị sai thành `NaN` | Rất nhỏ | **Xong** — [09](cai-tien/09-header-va-body.md) |
| 8 | Chốt mặc định bulkhead (hàng đợi 0 hay 4, N bao nhiêu) | Chịu tải | Mặc định hiện tại từ chối ~40% login ở 5 người cùng lúc | Rất nhỏ | **Xong** — giữ 2, hàng đợi 0 → 4 ([02 §5](02-ket-qua-do.md#5-chốt-mặc-định-bulkhead)) |
| 9 | Phân trang lịch sử giao dịch bằng con trỏ (keyset) | Tốc độ | `OFFSET` + `COUNT(*)` chậm dần khi lịch sử dài; chỉ đáng kể khi dữ liệu lớn | Vừa, **đổi API** | Để sau |
| 10 | Refresh token, thu hồi token | Bảo mật | Token sống 60 phút, không thu hồi được | Lớn | Để sau |
| 11 | Nhật ký kiểm toán (audit log) cho giao dịch tiền | Bảo mật | Truy vết ai làm gì | Vừa | Để sau |
| 12 | Giới hạn tần suất và bulkhead dùng chung giữa nhiều instance (Redis) | Chịu tải | Hiện đếm trong bộ nhớ từng tiến trình | Lớn, **đổi kiến trúc** | Để sau |

Ghi chú: CORS **không** cần làm — Nest không bật CORS mặc định, nên trình duyệt ở domain khác vốn đã không gọi được API.
