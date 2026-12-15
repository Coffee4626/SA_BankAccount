# Cải tiến hệ thống SA_BankAccount

**Phase 1** là hệ thống ngân hàng của một nhóm khác (`HUY-TD16/SA_BankAccount`): API NestJS, Prisma, PostgreSQL, có đăng ký/đăng nhập, mở/đóng tài khoản, nạp, rút, chuyển tiền. Nhóm đó cũng đã đo tải hệ thống trên Kaggle.

Nhóm mình lấy Phase 1 làm điểm xuất phát và cải tiến 4 mảng: **tốc độ, chịu tải, bảo mật, nghiệp vụ**. Để so sánh công bằng, nhóm mượn nguyên setting đo của Phase 1, tự đo lại bản gốc làm mốc, rồi đo các bản cải tiến trong cùng một lần chạy.

Toàn bộ code nằm trên nhánh `improvement/integration`.

## 1. Kết quả chính

So bản gốc (`c347c92`) với bản hiện tại, đo cùng setting Phase 1, cùng một session Kaggle:

| Chỉ số | Bản gốc | Hiện tại | Thay đổi |
| :--- | ---: | ---: | ---: |
| Đăng nhập, 1 người dùng: p95 | 325 ms | 84 ms | **−74%** |
| Đăng nhập: số lần tối đa mỗi giây (chỉ đăng nhập, tắt bulkhead) | 11,3 | 43,0 | **×3,8** |
| Toàn hệ thống cùng lúc: request thành công mỗi giây | 127,1 | 238,6 | **+88%** |
| Toàn hệ thống: p95 xem danh sách tài khoản | 365 ms | 108 ms | **−70%** |
| Toàn hệ thống: nạp + rút + chuyển mỗi giây | 21,9 | 25,8 | +18% |
| Sai lệch số dư sau khi đo | 0 | 0 | |
| Điểm bảo mật đã cải thiện | — | 10 | Xem §3.3 |
| Lỗi nghiệp vụ có thể làm sai tiền đã chặn | — | 3 | Xem §3.4 |

![Toàn hệ thống cùng lúc](images/ket-qua-toan-he-thong.png)

Trước khi so, nhóm kiểm tra setting: bản gốc đo lại chỉ lệch số Phase 1 tối đa 2,4%.

## 2. Phase 1 có vấn đề gì

| # | Vấn đề trong Phase 1 | Hệ quả | Cải tiến |
| :---: | :--- | :--- | :--- |
| 1 | Mật khẩu băm bcrypt 12 vòng | Đăng nhập kẹt ở ~11 lần/giây, ăn hết 4 lõi CPU | [01](cai-tien/01-bcrypt-rounds.md) |
| 2 | Pool kết nối DB để mặc định 10 | Tải vừa: request xếp hàng chờ kết nối dù CPU còn dư | [02](cai-tien/02-connection-pool.md) |
| 3 | Chuyển tiền gửi 4 câu SQL trong lúc giữ khoá | Các lệnh vào cùng tài khoản chờ nhau lâu | [03](cai-tien/03-chuyen-tien-gop-sql.md) |
| 4 | Không giới hạn số phép bcrypt chạy cùng lúc | Nhiều người đăng nhập → xem tài khoản, chuyển tiền chậm theo | [04](cai-tien/04-bulkhead-dang-nhap.md) |
| 5 | Gửi bao nhiêu request đăng nhập cũng được | Dò mật khẩu không giới hạn | [05](cai-tien/05-chong-do-mat-khau.md) |
| 6 | Email không tồn tại trả lời nhanh/chậm khác email có thật | Đoán được email nào đã đăng ký | [01](cai-tien/01-bcrypt-rounds.md#hệ-quả-phụ-lộ-email-đã-đăng-ký-và-cách-chặn), [05](cai-tien/05-chong-do-mat-khau.md) |
| 7 | JWT không cố định thuật toán | Token ký bằng thuật toán khác vẫn được kiểm | [05](cai-tien/05-chong-do-mat-khau.md) |
| 8 | Body trên 100 KB trả `500`; lộ `X-Powered-By`; thiếu header bảo mật | Lỗi server giả, lộ công nghệ | [06](cai-tien/06-header-va-body.md) |
| 9 | `429`/`503` không nói khi nào thử lại; `DB_POOL_MAX` sai thành `NaN` | Client gửi lại dồn dập; cấu hình sai không báo | [06](cai-tien/06-header-va-body.md) |
| 10 | Cùng `Idempotency-Key`, khác số tiền → trả `200` với lệnh cũ | Client tưởng lệnh mới đã chuyển | [07](cai-tien/07-idempotency-chuyen-tien.md) |
| 11 | Số tiền đọc từ DB là `Decimal` dù khai báo `string` | So sánh số tiền sai, 1 integration test fail sẵn | [07](cai-tien/07-idempotency-chuyen-tien.md) |
| 12 | Nạp/rút không có `Idempotency-Key` | Mạng rớt, client gửi lại → nạp/rút hai lần | [08](cai-tien/08-idempotency-nap-rut.md) |
| 13 | Không ghi lại ai nạp/rút/chuyển, từ IP nào, kể cả request bị từ chối | Có tranh chấp hoặc tài khoản bị chiếm thì không truy được | [09](cai-tien/09-nhat-ky-kiem-toan.md) |
| 14 | Access token sống 60 phút, không có đăng xuất, không thu hồi được | Token lộ là dùng được đến hết hạn | [10](cai-tien/10-refresh-token.md) |

## 3. Các cải tiến theo mảng

### 3.1 Tốc độ

| # | Cải tiến | Trước → sau | Code chính | Đo lại (setting Phase 1) |
| :---: | :--- | :--- | :--- | :--- |
| [01](cai-tien/01-bcrypt-rounds.md) | Hạ bcrypt xuống 10 vòng (mức tối thiểu OWASP) | 12 → 10 vòng | `BCRYPT_ROUNDS` trong `env.schema.ts`, `app.config.ts` | Đăng nhập 1 người: p95 325 → 84 ms. Tối đa 11,3 → 43,0 lần/giây |
| [02](cai-tien/02-connection-pool.md) | Tăng pool kết nối, có kiểm tra cấu hình | 10 → 15 kết nối | `prisma.service.ts`: `max: database.poolMax` | Không đổi ở đỉnh: CPU hết trước kết nối. Đo ban đầu: tải vừa +19% RPS |
| [03](cai-tien/03-chuyen-tien-gop-sql.md) | Gộp câu SQL khi chuyển tiền | 4 → 2 câu khi giữ khoá | `lockPairForUpdate`, `createMany` | 1 người: p95 −24%. Đo bổ sung: chuyển vào 1 tài khoản p95 ở 20 người −36%, đỉnh +12% ([04](04-do-bo-sung.md#1-pool-10-và-15-kết-nối)) |

Ví dụ — chuyển tiền khoá 2 tài khoản bằng 1 câu, thứ tự cố định để không deadlock:

```ts
// Trước: 2 câu SELECT ... FOR UPDATE, rồi 2 câu INSERT
const [first, second] = await ctx.accounts.lockPairForUpdate(firstId, secondId); // WHERE id IN (A, B) ORDER BY id FOR UPDATE
...
await ctx.transactions.createMany(entries);                                       // 1 INSERT, 2 dòng
```

### 3.2 Chịu tải

| # | Cải tiến | Trước → sau | Code chính | Đo lại (setting Phase 1) |
| :---: | :--- | :--- | :--- | :--- |
| [04](cai-tien/04-bulkhead-dang-nhap.md) | Bulkhead: chỉ 2 phép bcrypt chạy cùng lúc, 4 chỗ chờ, quá thì `503` + `Retry-After: 1` | Không giới hạn → 2 + hàng đợi 4 | `BcryptPasswordHasher.run`, `AuthCapacityExceededError` | Toàn hệ thống: các chức năng khác +35–50% so với tắt bulkhead; p95 xem danh sách giảm một nửa |

Đánh đổi: khi chỉ có đăng nhập, bulkhead giới hạn ở ~22 lần/giây (tắt thì 43). Mặc định hàng đợi 4 được chốt từ số đo ([02 §5](02-ket-qua-do.md#5-chốt-mặc-định-bulkhead)): hơn hàng đợi 0 ở mọi chức năng, ít `503` hơn 17%.

### 3.3 Bảo mật

| # | Cải tiến | Code chính | Kiểm bằng |
| :---: | :--- | :--- | :--- |
| [05](cai-tien/05-chong-do-mat-khau.md) | Giới hạn `/auth/*` 60 request/phút mỗi IP → `429` | `AuthRateLimitGuard`, `FixedWindowCounter` | Unit |
| [05](cai-tien/05-chong-do-mat-khau.md) | Khoá email 15 phút sau 5 lần sai, cả email không tồn tại | `LoginAttemptsPort`, `InMemoryLoginAttempts` | Unit, e2e |
| [01](cai-tien/01-bcrypt-rounds.md) | Hash giả cho email không tồn tại tạo lúc khởi động, cùng số vòng với hash thật | `LoginUseCase.prepareDummyHash` | Unit |
| [05](cai-tien/05-chong-do-mat-khau.md) | Băm lại hash cũ (12 vòng) sau khi đăng nhập đúng | `needsRehash`, `updatePasswordHash` | Unit |
| [05](cai-tien/05-chong-do-mat-khau.md) | JWT chỉ nhận HS256, từ chối `alg: none` | `jwt.verify(..., { algorithms: ["HS256"] })` | Unit với thư viện thật |
| [06](cai-tien/06-header-va-body.md) | Header bảo mật, bỏ `X-Powered-By` | `helmet` trong `main.ts` | E2e |
| [06](cai-tien/06-header-va-body.md) | Body tối đa 16 KB, quá thì `413` thay vì `500` | `useBodyParser`, filter lỗi | E2e |
| [06](cai-tien/06-header-va-body.md) | `Retry-After` cho `429`, `503`; kiểm `DB_POOL_MAX` lúc khởi động | `GlobalExceptionFilter`, `env.schema.ts` | Unit |
| [09](cai-tien/09-nhat-ky-kiem-toan.md) | Nhật ký kiểm toán cho nạp/rút/chuyển: ai, tài khoản, số tiền, kết quả, IP. Chỉ thêm, DB chặn sửa/xoá | `audit_logs`, `ctx.ledger.recordCash/recordTransfer`, `@RequestMetadata()` | Unit, integration, e2e |
| [10](cai-tien/10-refresh-token.md) | Access token 15 phút + refresh token dùng 1 lần; đăng xuất chặn token ngay; dùng lại token cũ → thu hồi cả phiên | `auth_sessions`, `refresh_tokens`, `RefreshSessionUseCase`, `LogoutUseCase` | Unit, integration, e2e |

Đo lại cho thấy đợt 2 không làm hệ thống chậm đi: lệch ±5% so với trước đó.

Ví dụ — tiền đổi thì chắc chắn có dòng nhật ký: số dư, sổ cái, nhật ký ghi trong **1 câu SQL** (CTE), không tách rời được và giữ khoá ngắn nhất:

```ts
const transaction = await ctx.ledger.recordCash({
  entry: { accountId, transactionType: 'DEBIT', referenceType: 'CASH_WITHDRAWAL', amount, balanceAfter: newBalance, ... },
  audit: entry,                 // outcome SUCCEEDED, reference_id = id giao dịch vừa ghi
});
```

### 3.4 Nghiệp vụ, đúng tiền

| # | Cải tiến | Trước | Sau |
| :---: | :--- | :--- | :--- |
| [07](cai-tien/07-idempotency-chuyen-tien.md) | Cùng key, khác nội dung lệnh chuyển | `200` + lệnh cũ | `409 IDEMPOTENCY_KEY_REUSED`, không chuyển |
| [07](cai-tien/07-idempotency-chuyen-tien.md) | Số tiền đọc từ DB đúng kiểu `string` | `Decimal`, so sánh sai | Đúng; integration test fail sẵn chạy qua |
| [08](cai-tien/08-idempotency-nap-rut.md) | `Idempotency-Key` cho nạp/rút | Gửi lại → nạp/rút 2 lần | `200` + giao dịch cũ, số dư không đổi |

Ví dụ — 5 request rút cùng key gửi đồng thời chỉ rút 1 lần, nhờ kiểm tra key **sau khi khoá dòng tài khoản**:

```ts
const account = await ctx.accounts.lockForUpdate(command.accountId);
const replay = await findCashReplay(ctx, account.id, command.idempotencyKey, { referenceType, amount, description });
if (replay) return { transaction: replay, isReplay: true };   // gửi lại → trả giao dịch cũ
```

Cột mới cần migration: `20261211230000_add_transaction_idempotency_key` (cột cho phép `NULL`, unique theo tài khoản + key).

## 4. Quá trình làm

| Bước | Làm gì | Kết quả |
| :---: | :--- | :--- |
| 1 | Đọc code và số đo Phase 1, tìm chỗ nghẽn | 3 chỗ nghẽn tốc độ (bcrypt, pool, SQL chuyển tiền), 1 lỗi nghiệp vụ idempotency |
| 2 | **Đợt 1:** cải tiến [01](cai-tien/01-bcrypt-rounds.md)–[04](cai-tien/04-bulkhead-dang-nhap.md), [07](cai-tien/07-idempotency-chuyen-tien.md). Đo ban đầu để chọn tham số | bcrypt 10, pool 15, gộp SQL phương án 3, bulkhead 2 |
| 3 | Chạy toàn bộ test trên bản đợt 1 | Thấy và sửa: hash giả lệch số vòng (lộ email), kiểu `Decimal`, test không chạy code mới, thiếu cấu hình bulkhead trong test |
| 4 | Xếp hạng việc tiếp theo theo mức rủi ro ([03](03-huong-phat-trien.md#3-đợt-2-đã-làm-theo-cách-xếp-này)) | 12 việc, chọn 8 việc nhỏ, rủi ro cao |
| 5 | **Đợt 2:** cải tiến [05](cai-tien/05-chong-do-mat-khau.md), [06](cai-tien/06-header-va-body.md), [08](cai-tien/08-idempotency-nap-rut.md) | Test e2e bắt thêm lỗi khởi tạo `InMemoryLoginAttempts`, body lớn trả `500` |
| 6 | Đo lại bản gốc, đợt 1, đợt 2 trong cùng session Kaggle, setting Phase 1 | Số ở §1, chi tiết ở [02](02-ket-qua-do.md) |
| 7 | Chốt mặc định bulkhead từ số đo | Hàng đợi 0 → 4 |
| 8 | **Đợt 3:** làm việc bảo mật còn lại trong danh sách xếp hạng: [09](cai-tien/09-nhat-ky-kiem-toan.md), [10](cai-tien/10-refresh-token.md) | Test bắt lỗi mock `createParamDecorator` sai, `TRUNCATE users` trong notebook đo hỏng khi có khoá ngoại mới |
| 9 | Đo chi phí đợt 3, gộp ghi tiền + nhật ký vào 1 câu SQL, đo lại ([04](04-do-bo-sung.md)) | Nhật ký làm debit đỉnh −11 đến −17%. Gộp xong: debit +45%, transfer +68% so với trước đợt 3 |

## 5. Cách đo

Chi tiết: [01-cach-do.md](01-cach-do.md).

| Hạng mục | Giá trị |
| :--- | :--- |
| Setting | Nguyên setting Phase 1: Kaggle 4 vCPU; API, PostgreSQL, k6 chung máy; 1 user, 20 tài khoản × 1 tỷ VND; 10 s làm nóng + 60 s đo; 3 lần, lấy trung vị |
| Mốc so sánh | Bản gốc do nhóm tự đo lại, **không** dùng số Phase 1. Số Phase 1 chỉ để kiểm tra setting |
| Phiên bản đo | Bản gốc, đợt 1, đợt 2, đợt 2 tắt bulkhead |
| Kiểm tra đúng tiền | Sau mỗi lượt đối soát số dư và sổ cái; 20 lệnh rút song song phải ra 10 thành công, 10 bị từ chối |

| Phần | Đo gì | Để trả lời |
| :---: | :--- | :--- |
| A | Từng chức năng: login, list, debit × 1, 5, 20 người dùng (VU) | Đúng ô Phase 1 → so trực tiếp |
| C | Thêm 50, 100 VU và 2 kiểu chuyển tiền | Đông người thì nghẽn ở đâu |
| B | 10 chức năng chạy cùng lúc, 72 VU | Các chức năng giành CPU của nhau thế nào |

## 6. Kết quả đo

Chi tiết và biểu đồ: [02-ket-qua-do.md](02-ket-qua-do.md). Đo bổ sung (pool, chi phí đợt 3, ghi 1 câu SQL): [04-do-bo-sung.md](04-do-bo-sung.md). Số liệu: [ket-qua/](ket-qua/).

![Request thành công mỗi giây theo số người dùng](images/ket-qua-rps-theo-vu.png)

Từng chức năng, mức cao nhất (request thành công/giây):

| Chức năng | Bản gốc | Hiện tại | Đang nghẽn ở |
| :--- | ---: | ---: | :--- |
| Đăng nhập | 11,3 | 22,0 (bulkhead bật) / 43,0 (tắt) | CPU bcrypt |
| Xem danh sách tài khoản | 423 | 428 | 1 luồng Node (CPU ≈100%) |
| Rút tiền cùng 1 tài khoản | 97 | 99 | Khoá dòng trong DB |
| Chuyển tiền, 10 cặp riêng | 146 | 139 | 1 luồng Node |
| Chuyển tiền vào 1 tài khoản | 67 | 70 | Khoá tài khoản đích |

Đọc bảng:

- Đăng nhập nhanh hơn rõ nhất, nhờ hạ bcrypt.
- Các chức năng còn lại không tăng ở mức cao nhất. Lý do: API chạy 1 luồng Node, CPU kín 1 lõi trước khi DB hay pool thành vấn đề. Muốn tăng phải chạy nhiều tiến trình (§8).
- Lợi ích lớn nằm ở **tải hỗn hợp**: bulkhead giữ CPU cho các chức năng khác, tổng request thành công tăng 88%.

Sau bảng này, đợt 3 gộp ghi số dư, sổ cái, nhật ký vào 1 câu SQL. Đo riêng, cùng session với bản đợt 2 ([04 §3](04-do-bo-sung.md#3-ghi-1-câu-sql)): rút cùng 1 tài khoản đỉnh **+45%**, chuyển tiền 10 cặp đỉnh **+68%**, CPU API khi chuyển tiền ở 20 VU 98% → 65%. Số trong bảng trên chưa gồm thay đổi này.

## 7. Kiểm thử

| Bộ test | Bản gốc | Đợt 1 | Đợt 2 | Hiện tại (đợt 3) |
| :--- | :---: | :---: | :---: | :---: |
| Unit | 172/172 | 178/178 | 202/202 | **232/232** |
| Integration (PostgreSQL 15 thật) | 45/46 | 46/46 | 47/47 | **55/55** |
| E2E HTTP | 6/6 | 8/8 | 11/11 | **14/14** |
| Swagger contract | đạt | đạt | đạt | **đạt** (12 route) |

Test mới kiểm:

- Đợt 2: khoá sau nhiều lần sai, `429` + `Retry-After`, JWT sai thuật toán, header bảo mật, `413`, idempotency nạp/rút (cả 5 request đồng thời trên PostgreSQL thật), bulkhead trao chỗ đúng thứ tự.
- Đợt 3: mỗi lệnh chuyển đồng thời có đúng 1 dòng nhật ký, DB chặn sửa nhật ký, 2 request refresh cùng token chỉ 1 thành công, đăng xuất chặn access token ngay.

## 8. Hướng phát triển tiếp theo

Chi tiết và lý do xếp: [03-huong-phat-trien.md](03-huong-phat-trien.md).

| Thứ tự | Việc | Mảng |
| :---: | :--- | :--- |
| 1 | Chạy nhiều tiến trình API để dùng hết 4 lõi | Chịu tải |
| 2 | Giới hạn, khoá đăng nhập, bulkhead, danh sách phiên thu hồi dùng chung qua Redis (cần cho việc 1) | Chịu tải, bảo mật |
| 3 | Phân trang lịch sử giao dịch bằng con trỏ | Tốc độ |
| 4 | PgBouncer khi chạy quá 6 instance | Chịu tải |

Refresh token, nhật ký kiểm toán (trước là việc 2, 3) và ghi tiền trong 1 câu SQL đã làm ở đợt 3.

## 9. Thư mục

Đọc theo thứ tự: README → [01](01-cach-do.md) → [02](02-ket-qua-do.md) → trang cải tiến cần xem.

```
docs-improvement/
├── README.md                 tổng quan (trang này)
├── 01-cach-do.md             chỉ số, setting, mốc so sánh
├── 02-ket-qua-do.md          kết quả đo, biểu đồ
├── 03-huong-phat-trien.md    việc tiếp theo, cách xếp thứ tự
├── 04-do-bo-sung.md          đo pool 10/15, chi phí đợt 3, ghi 1 câu SQL
├── cai-tien/                 mỗi cải tiến một trang: vấn đề, code trước/sau, kết quả
│   ├── 01–03                 tốc độ
│   ├── 04                    chịu tải
│   ├── 05–06, 09–10          bảo mật
│   └── 07–08                 nghiệp vụ
├── ket-qua/                  số liệu tải từ Kaggle
├── images/                   biểu đồ
├── notebooks/                notebook đo trên Kaggle
├── scripts/                  vẽ biểu đồ
└── tham-khao/                báo cáo đo ban đầu, setting riêng
```
