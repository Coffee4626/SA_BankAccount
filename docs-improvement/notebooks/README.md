# Notebook đo tải

Lần đo 1–6 theo [01 §3](../01-cach-do.md#3-các-lần-đo). Kết quả: [02-ket-qua-do.md](../02-ket-qua-do.md).

| Notebook | Lần đo | Đợt | Đo gì |
| :--- | :---: | :---: | :--- |
| [`sa-bankaccount-scaling-benchmark.ipynb`](sa-bankaccount-scaling-benchmark.ipynb) | trước | 1 | Chọn tham số cho [01](../cai-tien/01-bcrypt-rounds.md)–[03](../cai-tien/03-chuyen-tien-gop-sql.md): pool 10–30 và 11–17, 3 phương án SQL chuyển tiền, bcrypt 8–12 vòng. Setting riêng ([01 §6](../01-cach-do.md#6-các-lần-đo-riêng-trước-đây)) |
| [`do-bulkhead-ban-dau.ipynb`](do-bulkhead-ban-dau.ipynb) | trước | 1 | Chọn N cho bulkhead: 2/5/10, có/không hàng đợi ([04](../cai-tien/04-bulkhead-dang-nhap.md)) |
| [`improvement-load-test.ipynb`](improvement-load-test.ipynb) | 1 | 1, 2 | Bản gốc, đợt 1, đợt 2, đợt 2 tắt bulkhead; phần A, B, C ([02 §2](../02-ket-qua-do.md#2-đợt-1-và-đợt-2)) |
| [`do-pool-10-15.ipynb`](do-pool-10-15.ipynb) | 2 | 1, 2 | Chuyển tiền với pool 10 và 15 ([02 §2.4](../02-ket-qua-do.md#24-p95-chuyển-tiền-ở-20-vu-có-phải-do-pool)) |
| [`do-chi-phi-dot-3.ipynb`](do-chi-phi-dot-3.ipynb) | 3 | 3 | Chi phí nhật ký kiểm toán và phiên đăng nhập ([02 §3.1](../02-ket-qua-do.md#31-chi-phí-bản-đầu)) |
| [`do-ghi-1-cau-sql.ipynb`](do-ghi-1-cau-sql.ipynb) | 4 | 3 | Ghi 1 câu SQL ([02 §3.2](../02-ket-qua-do.md#32-ghi-1-câu-sql)) |
| [`do-dot-4.ipynb`](do-dot-4.ipynb) | 5 | 4 | Bản gốc, hết đợt 3, 4 tiến trình; phần A, B, C ([02 §4](../02-ket-qua-do.md#4-đợt-4)) |
| [`do-dot-4-phan-trang.ipynb`](do-dot-4-phan-trang.ipynb) | riêng | 4 | Phân trang `OFFSET` so với con trỏ, lịch sử 100.000 dòng ([12](../cai-tien/12-phan-trang-con-tro.md#đo-tải)) |
| [`do-dot-4-so-tien-trinh.ipynb`](do-dot-4-so-tien-trinh.ipynb) | 6 | 4 | 2 tiến trình, 4 tiến trình, 4 tiến trình pool 4 ([02 §4.3](../02-ket-qua-do.md#43-chọn-số-tiến-trình)) |

Notebook gốc của setting: [`kaggle-load-test.ipynb`](../../docs/performance/kaggle-load-test.ipynb) (nhóm làm Phase 1, không sửa).

Output đang lưu trong `sa-bankaccount-scaling-benchmark.ipynb` là một lần chạy khác với lần lấy số cho [báo cáo](../tham-khao/bao-cao-do-scale-ban-dau.md) và các trang 01–03. Với setting chạy vài giây mỗi mức, số giữa các lần lệch nhiều (ví dụ chuyển tiền vào 1 tài khoản ở 100 người: 70 so với 97 RPS), nhưng xu hướng giống nhau: bcrypt 10 vòng ×3,8 login, gộp SQL có lợi khi tranh khoá. Số so sánh chính thức vẫn là [02-ket-qua-do.md](../02-ket-qua-do.md).

## Chạy `improvement-load-test.ipynb`

1. Tạo notebook Kaggle từ file này. **Accelerator: None**, **Internet: On**.
2. Ô "Khai báo":
   - `TARGETS`: phiên bản cần đo. Thay `IMPROVED_COMMIT` (đợt 1) và `V2_COMMIT` (đợt 2) bằng SHA đầy đủ.
   - `TOOLS_COMMIT`: commit chứa script k6 mới (mặc định là đợt 2). Bản gốc chưa có script này.
   - Code lấy từ `REPO_URL`. Có Kaggle dataset chứa `<sha>.tar` (`git archive --format=tar -o <sha>.tar <sha>`) thì dùng file đó, tiện cho commit chưa push.
3. Chạy `MODE = 'smoke'` (~15 phút) để kiểm tra.
4. Đổi `MODE = 'full'`, chạy lại (~6–7 giờ với 4 phiên bản).
5. Kết quả: `/kaggle/working/improvement-full-<thời gian>.zip`

| File | Nội dung |
| :--- | :--- |
| `summary-per-service.csv` | Phần A + C, trung vị, theo `target × workload × vus` |
| `summary-all-services.csv` | Phần B, trung vị, theo `target × cấu hình × request` |
| `results-per-service.csv`, `results-all-services.json` | Từng lần chạy |
| `report.json` | Đối soát số dư, rút vượt số dư, thời gian chạy |
| `environment.json` | Máy, phần mềm, commit |
| `*-cpu.csv`, `*-ledger.json`, `*.log` | Dữ liệu thô |

Vẽ biểu đồ: `python docs-improvement/scripts/ve_bieu_do.py <thư mục đã giải nén> docs-improvement/images`
