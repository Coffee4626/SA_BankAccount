# Cách đo: chỉ số, setting và điểm baseline

Trang này giải thích **đo cái gì**, **đo trong điều kiện nào** và **so với mốc nào**, để mọi con số trong `docs-improvement/` đọc được theo cùng một cách.

## 1. Các chỉ số

| Chỉ số | Nghĩa | Tốt khi |
| :--- | :--- | :--- |
| **VU** (virtual user) | Một "người dùng ảo" do công cụ k6 giả lập. Mỗi VU gửi 1 request, đợi trả lời, nghỉ 0,1 giây rồi gửi tiếp, lặp lại suốt lượt đo. 20 VU ≈ 20 người cùng dùng hệ thống liên tục. VU **không** phải số request mỗi giây. | — |
| **RPS** (request/giây) | Số request hệ thống trả lời được mỗi giây, tính cả request lỗi. Đây là cách tính của Phase 1. | Cao |
| **RPS thành công** | Chỉ đếm request trả đúng kết quả mong đợi. Khác RPS khi có request bị từ chối (ví dụ `503` do bulkhead). | Cao |
| **p50 / p95 / p99** | Thời gian trả lời (ms). p95 = 95% request nhanh hơn mức này, 5% chậm hơn. p50 là mức "thông thường", p95/p99 là mức "những người kém may mắn nhất" phải chịu. | Thấp |
| **Tỉ lệ lỗi (%)** | Phần trăm request không trả đúng mã HTTP và nội dung mong đợi. Ngưỡng của Phase 1: dưới 1%. | Thấp |
| **Tỉ lệ 503 (%)** | Phần trăm request bị bulkhead chủ động từ chối (`AUTH_CAPACITY_EXCEEDED`). Tách riêng khỏi lỗi khác vì đây là hành vi có chủ đích. | Tuỳ mục tiêu |
| **CPU API (%)** | CPU tiến trình Node.js dùng, lấy mẫu mỗi giây. 100% = 1 lõi; máy đo có 4 lõi nên tối đa ~400%. | Thấp ở cùng RPS |
| **RAM API (MiB)** | Bộ nhớ lớn nhất tiến trình Node.js dùng trong lượt đo. | Thấp |
| **Đối soát số dư** | Sau mỗi lượt, đếm lại số dư và số dòng sổ cái trong DB, phải khớp đúng số request thành công. Lượt nào lệch là lượt đó hỏng, không lấy số. | Luôn khớp |

Mỗi cấu hình chạy **3 lần**, lấy **trung vị** (giá trị ở giữa) của từng chỉ số. Trung vị ít bị ảnh hưởng bởi một lần chạy bất thường hơn trung bình cộng.

## 2. Setting đo

Toàn bộ setting **mượn nguyên từ Phase 1** của nhóm trước (`sa-bank-phase1-kaggle-v1`, file `test/performance/protocol.json`), để số của nhóm mình so được với họ. Nhóm mình chỉ **thêm** workload và mức VU, không đổi tham số nào đã có.

| Hạng mục | Giá trị | Nguồn |
| :--- | :--- | :--- |
| Máy | Kaggle Notebook CPU, 4 vCPU, ~30 GB RAM, không GPU | Phase 1 |
| Bố trí | API, PostgreSQL và k6 chạy chung một máy | Phase 1 |
| Phần mềm | Node.js 24.22.0, PostgreSQL 15 (kho PGDG), k6 1.3.0 | Phase 1 |
| Ứng dụng | `NODE_ENV=production`, `UV_THREADPOOL_SIZE=4` | Phase 1 |
| `BCRYPT_ROUNDS`, `DB_POOL_MAX`, bulkhead | **Không đặt**: mỗi phiên bản dùng mặc định của chính nó (bản gốc: bcrypt 12, pool 10; bản cải tiến: bcrypt 10, pool 15, bulkhead 2) | Chủ ý: đo đúng thứ sẽ chạy thật |
| Dữ liệu mẫu | 1 user, 20 tài khoản PAYMENT × 1 tỷ VND, xoá và tạo lại trước **mỗi** lượt | Phase 1 |
| Một lượt đo | 10 giây làm nóng (không tính) + 60 giây đo, nghỉ 2 giây | Phase 1 |
| Nhịp mỗi VU | Nghỉ 0,1 giây giữa hai request, timeout 30 giây | Phase 1 |
| Lặp | 3 lần, lấy trung vị; lần lặp chẵn đảo thứ tự chạy | Phase 1 |
| Mức VU | 1, 5, 20 (của Phase 1) **+ 50, 100** | Thêm: mục tiêu scale của PR #4 |
| Workload | login, list, debit (của Phase 1) **+ transfer, transfer_hot** | Thêm: PR #4 |

File cấu hình đầy đủ: [`test/performance/protocol-improvement.json`](../test/performance/protocol-improvement.json).

## 3. Ba phần đo

### Phần A + C — từng chức năng riêng lẻ

Mỗi lượt chỉ có **một loại request**. Dùng để thấy tác dụng của từng cải tiến mà không bị chức năng khác che mất.

| Workload | Request | Ghi chú |
| :--- | :--- | :--- |
| `login` | `POST /auth/login` | Nặng CPU vì bcrypt. Giữ nguyên Phase 1 |
| `list` | `GET /accounts?page=1&limit=20` | Chỉ đọc. Giữ nguyên Phase 1 |
| `debit` | `POST /accounts/{id}/transactions` rút 1 VND | Mọi VU rút **cùng một** tài khoản → tranh chấp khoá dòng. Giữ nguyên Phase 1 |
| `transfer` | `POST /transfers` 1 VND | 10 cặp tài khoản cố định, ít tranh chấp khoá |
| `transfer_hot` | `POST /transfers` 1 VND | Mọi VU chuyển **vào cùng một** tài khoản → tranh chấp khoá dòng, giống "ví tổng" |

- **Phần A** = các ô trùng Phase 1 (login/list/debit × 1, 5, 20 VU): so thẳng được với số của nhóm trước.
- **Phần C** = phần nối dài (50, 100 VU và 2 workload chuyển tiền): **tăng số người dùng để xem chỗ nào nghẽn trước**. Đây là mục tiêu Wind-ltt06 được giao ở PR #4, đo lại theo setting chung.

Script: [`test/performance/k6-per-service.js`](../test/performance/k6-per-service.js). Phần login/list/debit chép nguyên logic kiểm tra kết quả từ script Phase 1.

### Phần B — toàn hệ thống cùng lúc

Kịch bản của Coffee4626 (PR #5), script [`test/performance/kaggle-all-services.js`](../test/performance/kaggle-all-services.js). 10 loại request chạy **song song**, tổng 72 VU, gửi từ 16 địa chỉ IP nguồn:

| Loại request | VU |
| :--- | :---: |
| login | 20 |
| register | 5 |
| list_accounts | 20 |
| account_detail | 5 |
| list_transactions | 5 |
| deposit, withdraw, transfer | 5 mỗi loại |
| open_account, close_account | 1 mỗi loại |

Dùng để thấy các chức năng **giành CPU của nhau** ra sao. Ví dụ: bcrypt của đăng nhập có làm chuyển tiền chậm theo không. Nhóm mình giữ nguyên cách tạo dữ liệu và đếm của PR #5, chỉ thêm đo CPU của API (Phase 1 có đo, PR #5 chưa đo).

Với bản cải tiến, phần B chạy 3 cấu hình bulkhead để thấy tác dụng của PR #5:
`2 / không hàng đợi` (mặc định), `tắt bulkhead`, `2 / hàng đợi 4`.

### Kiểm tra rút vượt số dư

Giống Phase 1: tài khoản 100.000 VND, 20 request cùng lúc rút 10.000 VND. Phải đúng 10 thành công, 10 bị từ chối `INSUFFICIENT_FUNDS`, số dư cuối bằng 0.

## 4. Điểm baseline

Có hai loại mốc, đừng nhầm:

| Mốc | Là gì | Dùng để |
| :--- | :--- | :--- |
| **Số Phase 1** (28/10 và 31/10/2026) | Số **nhóm trước** đo trên commit `a4a0f83`, trong [`docs/performance/phase1-load-test.md`](../docs/performance/phase1-load-test.md) | Đối chiếu: bản gốc nhóm mình đo lại phải ra cùng cỡ số này, chứng tỏ setting dựng lại đúng |
| **Baseline của nhóm** | Bản gốc `c347c92` (code giống hệt `a4a0f83`, chỉ khác tài liệu), **do nhóm mình đo lại** | Mốc so sánh chính thức cho mọi cải tiến |

Quy tắc: **baseline và bản cải tiến luôn chạy trong cùng một session Kaggle**. Máy Kaggle mỗi lần cấp có thể khác nhau một chút; chạy chung một session thì hai bên chịu cùng điều kiện máy.

Số Phase 1 để đối chiếu (trung vị 3 lần, nhóm trước đo):

| Workload | VU | RPS | p50 (ms) | p95 (ms) | p99 (ms) | CPU API |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| login | 1 | 2,50 | 297,08 | 309,99 | 321,65 | 74,18% |
| login | 5 | 10,86 | 352,83 | 388,96 | 422,55 | 369,32% |
| login | 20 | 11,34 | 1.649,11 | 1.736,08 | 1.783,00 | 388,99% |
| list | 1 | 9,49 | 3,89 | 4,37 | 4,91 | 3,64% |
| list | 5 | 47,17 | 4,49 | 6,19 | 8,61 | 14,80% |
| list | 20 | 188,60 | 4,27 | 7,40 | 15,70 | 49,54% |
| debit | 1 | 8,88 | 11,11 | 13,12 | 16,57 | 6,11% |
| debit | 5 | 44,52 | 10,76 | 13,25 | 21,30 | 24,82% |
| debit | 20 | 99,44 | 44,74 | 324,30 | 582,51 | 61,80% |

Baseline nhóm mình đo lại và kết quả bản cải tiến: [02-ket-qua-do.md](02-ket-qua-do.md).

## 5. Khác gì so với các lần đo riêng trước đây

Trước khi có bộ đo chung, mỗi thành viên tự đo theo cách riêng. Các số đó vẫn giữ trong từng trang cải tiến, nhưng **không so trực tiếp được** với nhau hay với Phase 1:

| Lần đo | Khác Phase 1 ở chỗ |
| :--- | :--- |
| Wind-ltt06 (PR #1–#4) | 40 user × 10 triệu VND; mỗi mức tải chỉ chạy 100–400 request trong vài giây; không nghỉ giữa request; `UV_THREADPOOL_SIZE=16`; notebook chưa có trong repo |
| Coffee4626 (PR #5) | Đúng setting Phase 1, nhưng đo trên code còn bcrypt 12 (trước khi gộp PR #3) và chưa đo CPU |

## 6. Chạy lại

Notebook: [`notebooks/improvement-load-test.ipynb`](notebooks/improvement-load-test.ipynb). Hướng dẫn: [`notebooks/README.md`](notebooks/README.md).
