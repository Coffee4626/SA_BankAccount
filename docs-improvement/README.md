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

**Đợt 2** — làm theo [thứ tự ưu tiên](03-thu-tu-uu-tien.md):

| # | Cải tiến | Loại | Code thay đổi | Chi tiết |
| :---: | :--- | :--- | :--- | :--- |
| 7 | Chống dò mật khẩu: giới hạn theo IP, khoá email sau 5 lần sai, băm lại hash cũ, cố định JWT HS256 | Bảo mật | `AuthRateLimitGuard`, `LoginAttemptsPort`, `needsRehash` | [07](cai-tien/07-chong-do-mat-khau.md) |
| 8 | `Idempotency-Key` cho nạp/rút | Nghiệp vụ | Cột `idempotency_key` + unique index, `findCashReplay` | [08](cai-tien/08-idempotency-nap-rut.md) |
| 9 | Header bảo mật, body tối đa 16 KB, trả 413 thay vì 500, `Retry-After`, kiểm tra `DB_POOL_MAX` | Bảo mật, cấu hình | `helmet`, filter lỗi, `env.schema.ts` | [09](cai-tien/09-header-va-body.md) |
| 10 | Mặc định bulkhead: hàng đợi 0 → 4 | Chịu tải | `BCRYPT_MAX_QUEUE` trong `env.schema.ts`, `app.config.ts` | [04](cai-tien/04-bulkhead-dang-nhap.md), [02 §5](02-ket-qua-do.md#5-chốt-mặc-định-bulkhead) |

PR #4 (Wind-ltt06) là báo cáo đo của #1–#3, đo theo setting riêng → [tham-khao/](tham-khao/bao-cao-scale-PR4.md).

## 2. Kết quả

Bản gốc, đợt 1 và đợt 2 đo trong cùng một session Kaggle, setting Phase 1. Chi tiết: [02-ket-qua-do.md](02-ket-qua-do.md).

Đo ngày 2026-12-11. Bản gốc đo lại lệch Phase 1 tối đa 2,4% → setting đúng.

| Chỉ số | Bản gốc | Đợt 2 | Thay đổi |
| :--- | ---: | ---: | ---: |
| Login 1 VU, p95 | 325 ms | 84 ms | −74% |
| Login đỉnh (chỉ login, tắt bulkhead) | 11,3/s | 43,0/s | ×3,8 |
| Toàn hệ thống, tổng RPS thành công | 127,1 | 238,6 | +88% |
| Toàn hệ thống, p95 list_accounts | 365 ms | 108 ms | −70% |
| Toàn hệ thống, nạp + rút + chuyển /s | 21,9 | 25,8 | +18% |
| list / debit / transfer, đỉnh (đo riêng) | 423 / 97 / 146 | 428 / 99 / 139 | ±5%, không đổi |
| Sai lệch tiền | 0 | 0 | |

Toàn hệ thống đo với bulkhead 2 + hàng đợi 4 (mặc định mới). Đợt 2 không chậm hơn đợt 1 (lệch ±5%).

![Toàn hệ thống](images/ket-qua-toan-he-thong.png)

| Bộ test | Gốc `c347c92` | Đợt 1 | Đợt 2 |
| :--- | :---: | :---: | :---: |
| Unit | 172/172 | 178/178 | 202/202 |
| Integration | 45/46 | 46/46 | 47/47 |
| E2E HTTP | 6/6 | 8/8 | 11/11 |
| Swagger | đạt | đạt | đạt |

## 3. Cách đo

[01-cach-do.md](01-cach-do.md): chỉ số, setting, ba phần đo, mốc so sánh.

## 4. Thứ tự ưu tiên

[03-thu-tu-uu-tien.md](03-thu-tu-uu-tien.md): 12 cải tiến xếp hạng; hạng 1–8 đã làm ở đợt 2.

## 5. Còn tồn đọng

| Mảng | Việc |
| :--- | :--- |
| Chịu tải | list, transfer kín 1 luồng Node: cần nhiều tiến trình API |
| Tốc độ | Lịch sử giao dịch dùng `OFFSET` + `COUNT(*)` (đổi API) |
| Bảo mật | Refresh token / thu hồi token; audit log |
| Chịu tải | Rate limit và bulkhead dùng chung khi chạy nhiều instance (Redis) |
| Đo lường | Notebook của Wind-ltt06 chưa có trong repo |

## 6. Thư mục

```
docs-improvement/
├── README.md
├── 01-cach-do.md        chỉ số, setting, baseline
├── 02-ket-qua-do.md     kết quả và biểu đồ
├── 03-thu-tu-uu-tien.md xếp hạng cải tiến tiếp theo
├── cai-tien/            mỗi cải tiến một trang
├── tham-khao/           báo cáo cũ, setting riêng
├── notebooks/           notebook Kaggle
├── scripts/             vẽ biểu đồ
├── ket-qua/             số liệu tải từ Kaggle
└── images/              biểu đồ
```
