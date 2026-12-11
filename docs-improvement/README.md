# Cải tiến SA_BankAccount

Cải tiến trên hệ thống Phase 1 của nhóm trước (`HUY-TD16/SA_BankAccount`). Toàn bộ đã gộp vào nhánh `improvement/integration`.

## 1. Các cải tiến

| # | Cải tiến | Loại | Người làm | Code thay đổi | Chi tiết |
| :---: | :--- | :--- | :--- | :--- | :--- |
| 1 | Pool kết nối DB 10 → 15 | Tốc độ | Wind-ltt06, PR #1 | `prisma.service.ts`: thêm `max: DB_POOL_MAX ?? 15` | [01](cai-tien/01-connection-pool.md) |
| 2 | Chuyển tiền: 4 → 2 câu SQL khi giữ khoá | Tốc độ | Wind-ltt06, PR #2 | Thêm `lockPairForUpdate`, `createMany` | [02](cai-tien/02-chuyen-tien-gop-sql.md) |
| 3 | bcrypt 12 → 10 vòng | Tốc độ | Wind-ltt06, PR #3 | Đổi mặc định `BCRYPT_ROUNDS` | [03](cai-tien/03-bcrypt-rounds.md) |
| 4 | Giới hạn số phép bcrypt chạy cùng lúc (bulkhead) | Chịu tải | Coffee4626, PR #5 | Hàng đợi trong `BcryptPasswordHasher`, lỗi `503` | [04](cai-tien/04-bulkhead-dang-nhap.md) |
| 5 | Chặn dùng lại `Idempotency-Key` cho lệnh khác | Nghiệp vụ | vnzoloboy09, PR #7 | So nội dung lệnh cũ, khác thì `409` | [05](cai-tien/05-idempotency-key.md) |
| 6 | Sửa lỗi khi gộp nhánh | Bảo mật, chất lượng | Gộp nhánh | Hash giả trong login, kiểu `Decimal`, test | [06](cai-tien/06-sua-loi-khi-gop-nhanh.md) |

PR #4 (Wind-ltt06) là báo cáo đo của #1–#3, đo theo setting riêng → [tham-khao/](tham-khao/bao-cao-scale-PR4.md).

## 2. Kết quả

Bản gốc và bản cải tiến đo trong cùng một session Kaggle, setting Phase 1. Chi tiết: [02-ket-qua-do.md](02-ket-qua-do.md).

<!-- KET-QUA-TOM-TAT -->

| Bộ test | Gốc `c347c92` | Cải tiến |
| :--- | :---: | :---: |
| Unit | 172/172 | 178/178 |
| Integration | 45/46 | 46/46 |
| E2E HTTP | 6/6 | 8/8 |
| Swagger | đạt | đạt |

## 3. Cách đo

[01-cach-do.md](01-cach-do.md): chỉ số, setting, ba phần đo, mốc so sánh.

## 4. Còn tồn đọng

| Mảng | Việc |
| :--- | :--- |
| Bảo mật | Chưa rate limit login/register |
| Bảo mật | Chưa có `helmet`, CORS, giới hạn body |
| Bảo mật | `jwt.verify` chưa cố định thuật toán; chưa có refresh/thu hồi token |
| Bảo mật | Tài khoản cũ còn hash 12 vòng, chậm hơn email không tồn tại → cần băm lại khi đăng nhập |
| Nghiệp vụ | Nạp/rút chưa có `Idempotency-Key` |
| Chịu tải | Bulkhead: chưa chốt mặc định hàng đợi; `503` thiếu `Retry-After`; giới hạn theo từng tiến trình |
| Tốc độ | Lịch sử giao dịch dùng `OFFSET` + `COUNT(*)` |
| Cấu hình | `DB_POOL_MAX` chưa được kiểm tra trong `env.schema.ts` |
| Đo lường | Notebook của Wind-ltt06 chưa có trong repo |

## 5. Thư mục

```
docs-improvement/
├── README.md
├── 01-cach-do.md        chỉ số, setting, baseline
├── 02-ket-qua-do.md     kết quả và biểu đồ
├── cai-tien/            mỗi cải tiến một trang
├── tham-khao/           báo cáo cũ, setting riêng
├── notebooks/           notebook Kaggle
├── scripts/             vẽ biểu đồ
├── ket-qua/             số liệu tải từ Kaggle
└── images/              biểu đồ
```
