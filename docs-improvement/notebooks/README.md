# Notebook đo tải

| Notebook | Của ai | Dùng để |
| :--- | :--- | :--- |
| [`improvement-load-test.ipynb`](improvement-load-test.ipynb) | Cả nhóm | Đo bản gốc và bản cải tiến cùng session, đủ phần A, B, C. **Số chính thức lấy từ đây.** |
| [`phase2-bulkhead-load-test.ipynb`](phase2-bulkhead-load-test.ipynb) | Coffee4626 (PR #5) | Ma trận bulkhead 2/5/10, có/không hàng đợi |
| `sa-bankaccount-scaling-benchmark` | Wind-ltt06 (PR #1–#4) | **Chưa có trong repo** (nằm trên Kaggle của Wind-ltt06) |
| [`kaggle-load-test.ipynb`](../../docs/performance/kaggle-load-test.ipynb) | Nhóm trước (Phase 1) | Gốc của setting. Không sửa |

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
