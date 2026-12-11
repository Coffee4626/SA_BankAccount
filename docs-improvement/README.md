# Cải tiến hệ thống SA_BankAccount

Thư mục này ghi lại những gì nhóm đã cải tiến trên hệ thống ngân hàng mà **nhóm trước làm ở Phase 1** (repo gốc `HUY-TD16/SA_BankAccount`). Mỗi cải tiến có: vấn đề là gì, code đã sửa ở đâu, đo được gì, và còn thiếu gì.

Toàn bộ cải tiến đã được gộp vào nhánh `improvement/integration`.

## 1. Tóm tắt các cải tiến

| # | Cải tiến | Loại | Người làm | Thay đổi chính trong code | Chi tiết |
| :---: | :--- | :--- | :--- | :--- | :--- |
| 1 | Tăng số kết nối DB từ 10 lên 15 | Tốc độ | Wind-ltt06 (PR #1) | `prisma.service.ts`: `new PrismaPg({ connectionString, max: DB_POOL_MAX ?? 15 })` | [cai-tien/01](cai-tien/01-connection-pool.md) |
| 2 | Chuyển tiền: khoá 2 tài khoản bằng 1 câu SQL, ghi 2 dòng sổ cái bằng 1 câu | Tốc độ | Wind-ltt06 (PR #2) | Thêm `lockPairForUpdate`, `createMany` vào Unit of Work; use case chuyển tiền dùng 2 hàm này | [cai-tien/02](cai-tien/02-chuyen-tien-gop-sql.md) |
| 3 | Giảm số vòng bcrypt từ 12 xuống 10 | Tốc độ (đổi lại một phần bảo mật) | Wind-ltt06 (PR #3) | Mặc định `BCRYPT_ROUNDS` = 10 ở `env.schema.ts`, `app.config.ts`, `.env.example`, `docker-compose.yml` | [cai-tien/03](cai-tien/03-bcrypt-rounds.md) |
| 4 | Giới hạn số phép băm mật khẩu chạy cùng lúc (bulkhead) | Chịu tải | Coffee4626 (PR #5) | Hàng đợi + giới hạn trong `BcryptPasswordHasher`; lỗi `503 AUTH_CAPACITY_EXCEEDED`; 3 biến `BCRYPT_MAX_*` | [cai-tien/04](cai-tien/04-bulkhead-dang-nhap.md) |
| 5 | Từ chối `Idempotency-Key` dùng lại cho lệnh chuyển tiền khác | Nghiệp vụ | vnzoloboy09 (PR #7) | `transfer-money.use-case.ts` so người nhận, số tiền, mô tả với lệnh cũ; khác thì `409` | [cai-tien/05](cai-tien/05-idempotency-key.md) |
| 6 | Sửa các lỗi lộ ra khi gộp nhánh | Bảo mật, chất lượng | Gộp nhánh | Hash giả trong login theo đúng số vòng bcrypt; adapter Prisma trả đúng kiểu `string`; test đủ cấu hình | [cai-tien/06](cai-tien/06-sua-loi-khi-gop-nhanh.md) |

PR #4 của Wind-ltt06 là báo cáo đo scale cho #1–#3; giữ ở [tham-khao/bao-cao-scale-PR4.md](tham-khao/bao-cao-scale-PR4.md) vì đo theo setting riêng.

## 2. Kết quả chính

Bản gốc và bản cải tiến được đo **trong cùng một session Kaggle**, bằng setting của Phase 1. Số đầy đủ, biểu đồ và cách đọc: **[02-ket-qua-do.md](02-ket-qua-do.md)**.

<!-- KET-QUA-TOM-TAT -->

Kiểm thử tự động (đã chạy lại trên cả hai bên):

| Bộ test | Bản gốc `c347c92` | Bản cải tiến |
| :--- | :---: | :---: |
| Unit | 172/172 | 178/178 |
| Integration (PostgreSQL 15) | 45/46 | 46/46 |
| E2E HTTP | 6/6 | 8/8 |
| Swagger contract | đạt | đạt |

## 3. Cách đo

Đọc trước khi xem số: **[01-cach-do.md](01-cach-do.md)**, gồm:

- Ý nghĩa từng chỉ số (VU, RPS, p95, CPU…).
- Setting đo, mượn nguyên từ Phase 1 của nhóm trước, và phần nhóm mình thêm.
- Ba phần đo: từng chức năng riêng (A), tăng dần số người dùng đến khi nghẽn (C), toàn hệ thống cùng lúc (B).
- Hai loại mốc: số Phase 1 của nhóm trước (để đối chiếu) và baseline nhóm mình tự đo lại (để so sánh).

## 4. Việc còn tồn đọng

Những điểm chưa làm, sẽ xử lý ở đợt cải tiến tiếp theo:

| Mảng | Việc |
| :--- | :--- |
| Bảo mật | Chưa giới hạn tần suất đăng nhập/đăng ký (chống dò mật khẩu) |
| Bảo mật | Chưa có `helmet`, chưa cấu hình CORS, chưa giới hạn kích thước body |
| Bảo mật | `jwt.verify` chưa chỉ định cố định thuật toán; chưa có refresh token / thu hồi token |
| Bảo mật | Tài khoản cũ còn hash 12 vòng → vẫn chậm hơn email không tồn tại; cần băm lại khi đăng nhập đúng |
| Nghiệp vụ | Nạp/rút tiền chưa có `Idempotency-Key` |
| Chịu tải | Bulkhead: mặc định chưa thống nhất (hàng đợi 0 hay 4), `503` thiếu `Retry-After`, giới hạn tính theo từng tiến trình |
| Tốc độ | Lịch sử giao dịch phân trang bằng `OFFSET` + `COUNT(*)` mỗi lần gọi |
| Cấu hình | `DB_POOL_MAX` chưa được kiểm tra trong `env.schema.ts` |
| Đo lường | Notebook đo của Wind-ltt06 chưa có trong repo |

## 5. Cấu trúc thư mục

```
docs-improvement/
├── README.md                  ← trang này
├── 01-cach-do.md              ← chỉ số, setting, baseline
├── 02-ket-qua-do.md           ← kết quả đo lại và biểu đồ
├── cai-tien/                  ← mỗi cải tiến một trang (vấn đề, code trước/sau, số đo)
├── tham-khao/                 ← báo cáo cũ đo theo setting riêng, giữ để tra cứu
├── notebooks/                 ← notebook Kaggle đo tải (của nhóm và của từng thành viên)
├── scripts/ve_bieu_do.py      ← vẽ biểu đồ từ kết quả notebook
├── ket-qua/                   ← số liệu tổng hợp tải về từ Kaggle
└── images/                    ← biểu đồ
```
