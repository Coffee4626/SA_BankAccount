# Cách đo

Trang này mô tả cách nhóm đo hiệu năng: chỉ số dùng, setting, sáu lần đo và nội dung từng phần đo. Nguyên tắc chung là dùng lại nguyên setting của Phase 1 để so sánh công bằng, và chỉ thêm những gì cần để thấy chỗ nghẽn mới (thêm mức người dùng, thêm workload chuyển tiền, thêm phần đo toàn hệ thống).

## 1. Chỉ số

Nhóm dùng lại các chỉ số của Phase 1 và thêm ba chỉ số để tách các loại lỗi và kiểm tính đúng của tiền.

| Chỉ số | Nghĩa | Tốt khi |
| :--- | :--- | :--- |
| **VU** | Người dùng ảo của k6. Gửi request → đợi trả lời → nghỉ 0,1 s → lặp. Không phải request/giây. | |
| **RPS** | Request trả lời được mỗi giây, tính cả lỗi (cách tính của Phase 1). | Cao |
| **RPS thành công** | Chỉ request trả đúng kết quả. | Cao |
| **p50 / p95 / p99** | Thời gian trả lời (ms). p95: 95% request nhanh hơn mức này. | Thấp |
| **Lỗi (%)** | Request sai mã HTTP hoặc sai nội dung. Ngưỡng Phase 1: < 1%. | Thấp |
| **503 (%)** | Request bị bulkhead từ chối (`AUTH_CAPACITY_EXCEEDED`). Tách khỏi lỗi khác. | Tuỳ mục tiêu |
| **CPU API (%)** | CPU của tiến trình Node.js, lấy mẫu mỗi giây. 100% = 1 lõi, tối đa ~400%. Chạy nhiều tiến trình (đợt 4): cộng tiến trình chính và mọi tiến trình con. | Thấp ở cùng RPS |
| **RAM API (MiB)** | Bộ nhớ lớn nhất trong lượt đo. Nhiều tiến trình: cộng tất cả. | Thấp |
| **Đối soát số dư** | Sau mỗi lượt, số dư và số dòng sổ cái phải khớp số request thành công. Lệch → bỏ lượt. | Luôn khớp |

Mỗi cấu hình chạy 3 lần, lấy **trung vị**.

## 2. Setting

Setting mượn nguyên Phase 1 (`test/performance/protocol.json`). Nhóm chỉ thêm workload, mức VU và cấu hình nhiều tiến trình cho đợt 4. Cột "Nguồn" ghi rõ mục nào là của Phase 1, mục nào nhóm thêm.

| Hạng mục | Giá trị | Nguồn |
| :--- | :--- | :--- |
| Máy | Kaggle CPU, 4 vCPU, ~30 GB RAM | Phase 1 |
| Bố trí | API, PostgreSQL, k6 chung một máy | Phase 1 |
| Phần mềm | Node.js 24.22.0, PostgreSQL 15, k6 1.3.0 | Phase 1 |
| Ứng dụng | `NODE_ENV=production`, `UV_THREADPOOL_SIZE=4` | Phase 1 |
| `API_WORKERS`, Redis (đợt 4) | Ghi rõ trong từng lần đo; Redis chạy cùng máy | Nhóm thêm |
| `BCRYPT_ROUNDS`, `DB_POOL_MAX`, bulkhead | Không đặt → mỗi bản dùng mặc định của nó (gốc: 12, 10, không có; cải tiến: 10, 15, 2) | Đo đúng thứ chạy thật |
| `AUTH_RATE_LIMIT_PER_MINUTE` (từ đợt 2) | `0` (tắt) | k6 thay nhiều người bằng 1 IP; bật thì gần như mọi login bị `429`, không đo được năng lực xử lý. Tác dụng của giới hạn kiểm bằng e2e |
| Dữ liệu | 1 user, 20 tài khoản × 1 tỷ VND, tạo lại mỗi lượt | Phase 1 |
| Một lượt | 10 s làm nóng + 60 s đo, nghỉ 2 s | Phase 1 |
| Lặp | 3 lần, lần chẵn đảo thứ tự | Phase 1 |
| VU | 1, 5, 20 **+ 50, 100** | Nhóm thêm |
| Workload | login, list, debit **+ transfer, transfer_hot** | Nhóm thêm |

Cấu hình đầy đủ: [`protocol-improvement.json`](../test/performance/protocol-improvement.json).

## 3. Các lần đo

Nhóm đo tổng cộng 6 lần, mỗi lần là 1 session Kaggle (Hình 1). Các phiên bản trong cùng lần đo chạy xen kẽ trên cùng máy. Máy Kaggle lệch tới ~12% giữa các session, nên **chỉ so các phiên bản trong cùng một lần đo**. Mỗi phiên bản dùng migration của chính nó. Ngoài 6 lần này, phân trang con trỏ có một lần đo riêng với setting khác ([12](cai-tien/12-phan-trang-con-tro.md#đo-tải)).

| Lần | Đợt | Phiên bản (commit) | Phần | Notebook | Số liệu |
| :---: | :--- | :--- | :---: | :--- | :--- |
| 1 | 1, 2 | Bản gốc `c347c92`; đợt 1 `fd35e1e`; đợt 2 `190dc12`; đợt 2 tắt bulkhead | A, B, C | [improvement-load-test](notebooks/improvement-load-test.ipynb) | [dot-1-2](ket-qua/dot-1-2/) |
| 2 | 1, 2 | Bản gốc; hết đợt 2 `c453085` với pool 10 và 15 | C | [do-pool-10-15](notebooks/do-pool-10-15.ipynb) | [dot-1-2-pool](ket-qua/dot-1-2-pool/) |
| 3 | 3 | Hết đợt 2 `c453085`; đợt 3 bản đầu `b67eb4d` | A, C | [do-chi-phi-dot-3](notebooks/do-chi-phi-dot-3.ipynb) | [dot-3-chi-phi](ket-qua/dot-3-chi-phi/) |
| 4 | 3 | Hết đợt 2; đợt 3 bản đầu; hết đợt 3 `1a9386c` (ghi 1 câu SQL) | A, C | [do-ghi-1-cau-sql](notebooks/do-ghi-1-cau-sql.ipynb) | [dot-3-ghi-1-cau-sql](ket-qua/dot-3-ghi-1-cau-sql/) |
| 5 | 4 | Bản gốc; hết đợt 3; đợt 4 `f7856fc` với 4 tiến trình | A, B, C | [do-dot-4](notebooks/do-dot-4.ipynb) | [dot-4](ket-qua/dot-4/) |
| 6 | 4 | Hết đợt 3; đợt 4 với 2 tiến trình, 4 tiến trình, 4 tiến trình pool 4 | B, C | [do-dot-4-so-tien-trinh](notebooks/do-dot-4-so-tien-trinh.ipynb) | [dot-4-so-tien-trinh](ket-qua/dot-4-so-tien-trinh/) |

Lần 1 đo đủ 4 phiên bản để có mốc chung. Các lần sau chỉ đo phiên bản cần so, luôn kèm bản ngay trước đợt đó.

![Hình 1](images/hinh-cac-lan-do.png)

**Hình 1: Sáu lần đo.** Mỗi hàng là một session Kaggle, chấm là phiên bản được đo, vàng là bản gốc. Chỉ so các phiên bản trên cùng một hàng.

## 4. Ba phần đo

Mỗi lần đo gồm một hoặc nhiều trong ba phần. Phần A và C đo từng chức năng riêng lẻ để tìm chỗ nghẽn của chức năng đó. Phần B chạy mọi chức năng cùng lúc để xem chúng giành tài nguyên của nhau thế nào.

### A và C: từng chức năng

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

### B: toàn hệ thống cùng lúc

Kịch bản của nhóm ([`kaggle-all-services.js`](../test/performance/kaggle-all-services.js)). 72 VU, 16 IP nguồn, 10 loại request song song:

| Request | VU |
| :--- | :---: |
| login, list_accounts | 20 mỗi loại |
| register | 5 |
| account_detail, list_transactions, deposit, withdraw, transfer | 5 mỗi loại |
| open_account, close_account | 1 mỗi loại |

Mục đích: xem các chức năng giành CPU của nhau. Có đo CPU API.
Lần 1 chạy 3 cấu hình bulkhead: `2 / không hàng đợi` (mặc định lúc đo), `tắt`, `2 / hàng đợi 4` (mặc định mới sau đo). Lần 5, 6 chạy thêm `1 / hàng đợi 2` vì đợt 4 tính bulkhead riêng từng tiến trình.

### Rút vượt số dư

Như Phase 1: tài khoản 100.000 VND, 20 request cùng rút 10.000. Phải đúng 10 thành công, 10 `INSUFFICIENT_FUNDS`, số dư 0.

## 5. Mốc so sánh

Nhóm dùng hai mốc. Số Phase 1 chỉ để kiểm setting; mốc chính thức là bản gốc do nhóm tự đo lại.

| Mốc | Là gì | Dùng để |
| :--- | :--- | :--- |
| **Số Phase 1** | Nhóm trước đo trên `a4a0f83` ([phase1-load-test.md](../docs/performance/phase1-load-test.md)) | Đối chiếu: bản gốc đo lại phải cùng cỡ số → setting dựng đúng |
| **Baseline nhóm** | Bản gốc `c347c92` (code y hệt `a4a0f83`), nhóm tự đo | Mốc chính thức |

Mỗi lần đo luôn có bản ngay trước đợt đang đo, chạy trong cùng session ([§3](#3-các-lần-đo)).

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

Trước khi dựng lại setting Phase 1, nhóm có hai lần đo nhanh để chọn tham số. Hai lần này khác setting nên không so trực tiếp được với Phase 1:

| Lần đo | Khác Phase 1 |
| :--- | :--- |
| Đo ban đầu cải tiến [01](cai-tien/01-bcrypt-rounds.md)–[03](cai-tien/03-chuyen-tien-gop-sql.md) ([báo cáo](tham-khao/bao-cao-do-scale-ban-dau.md), [notebook](notebooks/sa-bankaccount-scaling-benchmark.ipynb)) | 40 user × 10 triệu VND; 100–400 request mỗi mức, vài giây; không nghỉ; `UV_THREADPOOL_SIZE=16` |
| Đo ban đầu bulkhead [04](cai-tien/04-bulkhead-dang-nhap.md) ([notebook](notebooks/do-bulkhead-ban-dau.ipynb)) | Đúng setting, nhưng code còn bcrypt 12 và chưa đo CPU |

## 7. Chạy lại

Mọi lần đo chạy lại được từ notebook; hướng dẫn ở [`notebooks/README.md`](notebooks/README.md). Hình trong tài liệu vẽ lại bằng [`scripts/ve_hinh.py`](scripts/ve_hinh.py).
