# Hướng phát triển tiếp theo

Trang này nêu cách nhóm chọn việc cho từng đợt và những việc còn lại sau đợt 4. Việc còn lại được xếp theo cùng tiêu chí đã dùng cho đợt 2, 3, 4.

## 1. Cách xếp thứ tự

Theo thứ tự quan trọng:

1. **Mất tiền hoặc lộ dữ liệu** nếu không làm → làm trước.
2. **Số đo cho thấy đang là chỗ nghẽn** → làm trước việc chỉ "có thể nhanh hơn".
3. **Công sức nhỏ, rủi ro thấp** → làm sớm.
4. **Đổi API hoặc kiến trúc** → làm sau, cần thống nhất trước.

## 2. Việc tiếp theo

Không còn việc nào thuộc nhóm "mất tiền hoặc lộ dữ liệu": mọi lệnh tiền đều có `Idempotency-Key`, nhật ký kiểm toán và đối soát khớp ở mọi lượt đo. Các việc còn lại đều là chỗ nghẽn đã đo được hoặc rủi ro vận hành.

| # | Việc | Vì sao | Cách làm dự kiến | Tiêu chí |
| :---: | :--- | :--- | :--- | :--- |
| 1 | Bớt đuôi p95 khi nhiều lệnh ghi vào cùng một tài khoản | Nhiều tiến trình làm p95 dài ra 1,5–2,8 lần ([02 §4.3](02-ket-qua-do.md#43-chọn-số-tiến-trình)); pool nhỏ bớt được một phần nhưng làm chậm request đọc | Xếp hàng lệnh ghi theo từng tài khoản trong Redis hoặc trong tiến trình trước khi lấy kết nối DB, để chỉ một lệnh mỗi tài khoản chờ khoá | 2 |
| 2 | Bulkhead dùng chung giữa các tiến trình | Hiện phải tự giữ `API_WORKERS` × `BCRYPT_MAX_CONCURRENT` ≤ 2; đặt sai thì tải hỗn hợp giảm tới 43% ([02 §4.2](02-ket-qua-do.md#42-toàn-hệ-thống-cùng-lúc)) | Đếm số phép bcrypt đang chạy trong Redis, hoặc tự chia giới hạn theo số tiến trình lúc khởi động | 2, 3 |
| 3 | Đo lại số tiến trình khi tách máy | Kết luận "2 tiến trình" chỉ đúng khi API, PostgreSQL, k6 chung 4 lõi | Chạy DB và k6 trên máy riêng, đo 1, 2, 4 tiến trình | 2 |
| 4 | Đo phân trang con trỏ với lịch sử dài | Dữ liệu đo chỉ có vài dòng mỗi tài khoản nên chưa thấy lợi ích ([12](cai-tien/12-phan-trang-con-tro.md)) | Tạo tài khoản có hàng nghìn giao dịch, so trang đầu và trang thứ 50 | 3 |
| 5 | PgBouncer | 2 tiến trình × pool 15 = 30 kết nối; instance thứ 4 sẽ vượt giới hạn 97 | PgBouncer chế độ transaction trước PostgreSQL | 4 |
| 6 | Redis có dự phòng | Redis 1 node, không lưu xuống đĩa; mất Redis thì cho qua giới hạn đăng nhập | Redis Sentinel hoặc dịch vụ Redis có sao lưu | 4 |

Cột "Tiêu chí" là số thứ tự ở §1.

## 3. Đã kiểm, không cần làm

| Việc | Vì sao bỏ |
| :--- | :--- |
| Đổi pool 15 về 10 | Đo lại cho kết quả như nhau ([02 §2.4](02-ket-qua-do.md#24-p95-chuyển-tiền-ở-20-vu-có-phải-do-pool)) |
| CORS | Nest không bật CORS mặc định; trình duyệt ở domain khác vốn đã không gọi được API |
