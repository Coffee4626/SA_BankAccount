# Cách đo

## 1. Chỉ số

| Chỉ số | Nghĩa | Tốt khi |
| :--- | :--- | :--- |
| **VU** | Người dùng ảo của k6. Gửi request → đợi trả lời → nghỉ 0,1 s → lặp. Không phải request/giây. | — |
| **RPS** | Request trả lời được mỗi giây, tính cả lỗi (cách tính của Phase 1). | Cao |
| **RPS thành công** | Chỉ request trả đúng kết quả. | Cao |
| **p50 / p95 / p99** | Thời gian trả lời (ms). p95: 95% request nhanh hơn mức này. | Thấp |
| **Lỗi (%)** | Request sai mã HTTP hoặc sai nội dung. Ngưỡng Phase 1: < 1%. | Thấp |
| **503 (%)** | Request bị bulkhead từ chối (`AUTH_CAPACITY_EXCEEDED`). Tách khỏi lỗi khác. | Tuỳ mục tiêu |
| **CPU API (%)** | CPU của tiến trình Node.js, lấy mẫu mỗi giây. 100% = 1 lõi, tối đa ~400%. | Thấp ở cùng RPS |
| **RAM API (MiB)** | Bộ nhớ lớn nhất trong lượt đo. | Thấp |
| **Đối soát số dư** | Sau mỗi lượt, số dư và số dòng sổ cái phải khớp số request thành công. Lệch → bỏ lượt. | Luôn khớp |

Mỗi cấu hình chạy 3 lần, lấy **trung vị**.

## 2. Setting

Mượn nguyên Phase 1 (`test/performance/protocol.json`). Nhóm chỉ thêm workload và mức VU.

| Hạng mục | Giá trị | Nguồn |
| :--- | :--- | :--- |
| Máy | Kaggle CPU, 4 vCPU, ~30 GB RAM | Phase 1 |
| Bố trí | API, PostgreSQL, k6 chung một máy | Phase 1 |
| Phần mềm | Node.js 24.22.0, PostgreSQL 15, k6 1.3.0 | Phase 1 |
| Ứng dụng | `NODE_ENV=production`, `UV_THREADPOOL_SIZE=4` | Phase 1 |
| `BCRYPT_ROUNDS`, `DB_POOL_MAX`, bulkhead | Không đặt → mỗi bản dùng mặc định của nó (gốc: 12, 10, không có; cải tiến: 10, 15, 2) | Đo đúng thứ chạy thật |
| `AUTH_RATE_LIMIT_PER_MINUTE` (đợt 2) | `0` (tắt) | k6 thay nhiều người bằng 1 IP; bật thì gần như mọi login bị `429`, không đo được năng lực xử lý. Tác dụng của giới hạn kiểm bằng e2e |
| Dữ liệu | 1 user, 20 tài khoản × 1 tỷ VND, tạo lại mỗi lượt | Phase 1 |
| Một lượt | 10 s làm nóng + 60 s đo, nghỉ 2 s | Phase 1 |
| Lặp | 3 lần, lần chẵn đảo thứ tự | Phase 1 |
| VU | 1, 5, 20 **+ 50, 100** | Nhóm thêm |
| Workload | login, list, debit **+ transfer, transfer_hot** | Nhóm thêm |

Cấu hình đầy đủ: [`protocol-improvement.json`](../test/performance/protocol-improvement.json).

## 3. Phiên bản được đo

| Nhãn | Commit | Nội dung |
| :--- | :--- | :--- |
| `baseline` | `c347c92` | Bản gốc |
| `improved` | `426620d` | Đợt 1: bcrypt 10 vòng, pool 15, gộp SQL chuyển tiền, bulkhead, idempotency chuyển tiền |
| `improved-v2` | `e8c0e9a` | Đợt 2: thêm bảo mật, idempotency nạp/rút |
| `improved-no-bulkhead` | `e8c0e9a` | Đợt 2, tắt bulkhead — chỉ đo login, để tách tác dụng của bulkhead |

Cả 4 chạy trong **cùng một session Kaggle**; mỗi lần lặp đổi thứ tự. Mỗi phiên bản dùng migration của chính nó.

## 4. Ba phần đo

### A + C — từng chức năng

Mỗi lượt một loại request. Script: [`k6-per-service.js`](../test/performance/k6-per-service.js).

| Workload | Request | Ghi chú |
| :--- | :--- | :--- |
| `login` | `POST /auth/login` | Nặng CPU (bcrypt) |
| `list` | `GET /accounts?page=1&limit=20` | Chỉ đọc |
| `debit` | Rút 1 VND | Mọi VU rút cùng 1 tài khoản → tranh khoá |
| `transfer` | Chuyển 1 VND | 10 cặp cố định, ít tranh khoá |
| `transfer_hot` | Chuyển 1 VND | Mọi VU chuyển vào cùng 1 tài khoản → tranh khoá |

- **A**: ô trùng Phase 1 (login/list/debit × 1, 5, 20 VU). So thẳng với nhóm trước.
- **C**: phần nối dài (50, 100 VU, 2 workload chuyển tiền). Tìm chỗ nghẽn khi tăng người dùng.

Logic kiểm tra login/list/debit chép nguyên từ script Phase 1.

### B — toàn hệ thống cùng lúc

Kịch bản của nhóm ([`kaggle-all-services.js`](../test/performance/kaggle-all-services.js)). 72 VU, 16 IP nguồn, 10 loại request song song:

| Request | VU |
| :--- | :---: |
| login, list_accounts | 20 mỗi loại |
| register | 5 |
| account_detail, list_transactions, deposit, withdraw, transfer | 5 mỗi loại |
| open_account, close_account | 1 mỗi loại |

Mục đích: xem các chức năng giành CPU của nhau. Có đo CPU API.
Đợt 1 và đợt 2 chạy 3 cấu hình bulkhead: `2 / không hàng đợi` (mặc định lúc đo), `tắt`, `2 / hàng đợi 4` (mặc định mới sau đo).

### Rút vượt số dư

Như Phase 1: tài khoản 100.000 VND, 20 request cùng rút 10.000. Phải đúng 10 thành công, 10 `INSUFFICIENT_FUNDS`, số dư 0.

## 5. Mốc so sánh

| Mốc | Là gì | Dùng để |
| :--- | :--- | :--- |
| **Số Phase 1** | Nhóm trước đo trên `a4a0f83` ([phase1-load-test.md](../docs/performance/phase1-load-test.md)) | Đối chiếu: bản gốc đo lại phải cùng cỡ số → setting dựng đúng |
| **Baseline nhóm** | Bản gốc `c347c92` (code y hệt `a4a0f83`), nhóm tự đo | Mốc chính thức |

Baseline và bản cải tiến luôn chạy **cùng một session Kaggle**.

Số Phase 1 (trung vị 3 lần):

| Workload | VU | RPS | p50 | p95 | p99 | CPU |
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

(ms cho p50/p95/p99.)

## 6. Các lần đo riêng trước đây

Không so trực tiếp được với Phase 1:

| Lần đo | Khác Phase 1 |
| :--- | :--- |
| Đo ban đầu cải tiến [01](cai-tien/01-bcrypt-rounds.md)–[03](cai-tien/03-chuyen-tien-gop-sql.md) ([báo cáo](tham-khao/bao-cao-do-scale-ban-dau.md), [notebook](notebooks/sa-bankaccount-scaling-benchmark.ipynb)) | 40 user × 10 triệu VND; 100–400 request mỗi mức, vài giây; không nghỉ; `UV_THREADPOOL_SIZE=16` |
| Đo ban đầu bulkhead [04](cai-tien/04-bulkhead-dang-nhap.md) ([notebook](notebooks/do-bulkhead-ban-dau.ipynb)) | Đúng setting, nhưng code còn bcrypt 12 và chưa đo CPU |

## 7. Chạy lại

[`notebooks/README.md`](notebooks/README.md).
