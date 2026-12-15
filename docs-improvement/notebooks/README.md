# Notebook đo tải

| Notebook | Dùng để |
| :--- | :--- |
| [`improvement-load-test.ipynb`](improvement-load-test.ipynb) | Đo bản gốc và các bản cải tiến trong cùng session, đủ phần A, B, C. **Số chính thức lấy từ đây.** |
| [`sa-bankaccount-scaling-benchmark.ipynb`](sa-bankaccount-scaling-benchmark.ipynb) | Đo ban đầu để chọn tham số cho cải tiến [01](../cai-tien/01-bcrypt-rounds.md)–[03](../cai-tien/03-chuyen-tien-gop-sql.md): pool 10–30 và 11–17, 3 phương án SQL chuyển tiền, bcrypt 8–12 vòng, trước/sau trên 6 luồng. Setting riêng ([01-cach-do §6](../01-cach-do.md#6-các-lần-đo-riêng-trước-đây)) |
| [`do-pool-10-15.ipynb`](do-pool-10-15.ipynb) | Đo bổ sung: transfer với pool 10 và 15 kết nối ([04-do-bo-sung §1](../04-do-bo-sung.md#1-pool-10-và-15-kết-nối)) |
| [`do-chi-phi-dot-3.ipynb`](do-chi-phi-dot-3.ipynb) | Đo bổ sung: chi phí nhật ký kiểm toán và phiên đăng nhập ([04-do-bo-sung §2](../04-do-bo-sung.md#2-chi-phí-của-đợt-3)) |
| [`do-ghi-1-cau-sql.ipynb`](do-ghi-1-cau-sql.ipynb) | Đo bổ sung: trước đợt 3, nhật ký câu riêng, ghi 1 câu SQL ([04-do-bo-sung §3](../04-do-bo-sung.md#3-ghi-1-câu-sql)) |
| [`do-bulkhead-ban-dau.ipynb`](do-bulkhead-ban-dau.ipynb) | Đo ban đầu để chọn N cho bulkhead: 2/5/10, có/không hàng đợi ([04](../cai-tien/04-bulkhead-dang-nhap.md)) |
| [`kaggle-load-test.ipynb`](../../docs/performance/kaggle-load-test.ipynb) | Của nhóm làm Phase 1. Gốc của setting. Không sửa |

Output đang lưu trong `sa-bankaccount-scaling-benchmark.ipynb` là một lần chạy khác với lần lấy số cho [báo cáo](../tham-khao/bao-cao-do-scale-ban-dau.md) và các trang 01–03. Với setting chạy vài giây mỗi mức, số giữa các lần lệch nhiều (ví dụ chuyển tiền vào 1 tài khoản ở 100 người: 70 so với 97 RPS), nhưng xu hướng giống nhau: bcrypt 10 vòng ×3,8 login, gộp SQL có lợi khi tranh khoá. Số so sánh chính thức vẫn là [02-ket-qua-do.md](../02-ket-qua-do.md).

## Chạy `improvement-load-test.ipynb`

1. Tạo notebook Kaggle từ file này. **Accelerator: None**, **Internet: On**.
2. Ô "Khai báo":
   - `TARGETS`: phiên bản cần đo. Thay `IMPROVED_COMMIT` (đợt 1) và `V2_COMMIT` (đợt 2) bằng SHA đầy đủ.
   - `TOOLS_COMMIT`: commit chứa script k6 mới (mặc định là đợt 2). Bản gốc chưa có script này.
   - Code lấy từ `REPO_URL`. Có Kaggle dataset chứa `<sha>.tar` (`git archive --format=tar -o <sha>.tar <sha>`) thì dùng file đó — tiện cho commit chưa push.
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
