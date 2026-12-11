# Notebook đo tải

| Notebook | Của ai | Dùng để |
| :--- | :--- | :--- |
| [`improvement-load-test.ipynb`](improvement-load-test.ipynb) | Cả nhóm (bộ đo chung) | Đo bản gốc và bản cải tiến trong cùng một session, đủ 3 phần A, B, C. **Số chính thức lấy từ notebook này.** |
| [`phase2-bulkhead-load-test.ipynb`](phase2-bulkhead-load-test.ipynb) | Coffee4626 (PR #5) | Ma trận bulkhead 2/5/10, có và không có hàng đợi, kịch bản toàn hệ thống |
| `sa-bankaccount-scaling-benchmark` | Wind-ltt06 (PR #1–#4) | **Chưa có trong repo**, đang nằm trên tài khoản Kaggle của Wind-ltt06. Cần thêm vào thư mục này |
| [`../../docs/performance/kaggle-load-test.ipynb`](../../docs/performance/kaggle-load-test.ipynb) | Nhóm trước (Phase 1) | Bản gốc của setting đo. Giữ nguyên, không sửa |

## Chạy `improvement-load-test.ipynb`

1. Tạo notebook mới trên Kaggle từ file này. Chọn **Accelerator: None**, **Internet: On**.
2. Trong ô "Khai báo":
   - `TARGETS`: danh sách phiên bản cần đo. Mặc định là bản gốc `c347c92` và bản cải tiến. Thay chữ `IMPROVED_COMMIT` bằng SHA đầy đủ của commit cải tiến.
   - `TOOLS_COMMIT`: commit chứa script k6 mới (thường chính là commit cải tiến). Bản gốc chưa có các script này, nên script luôn lấy từ commit này.
   - Code lấy từ `REPO_URL` (repo fork của nhóm). Nếu đính kèm một Kaggle dataset có file `<commit>.tar` (tạo bằng `git archive --format=tar -o <sha>.tar <sha>`), notebook dùng file đó thay vì clone, tiện cho commit chưa push.
3. Chạy `MODE = 'smoke'` trước (khoảng 15 phút) để chắc mọi thứ chạy được.
4. Đổi `MODE = 'full'` rồi chạy lại toàn bộ. Bản đầy đủ mất khoảng 4–5 giờ.
5. Kết quả nằm trong `/kaggle/working/improvement-full-<thời gian>.zip`:

| File | Nội dung |
| :--- | :--- |
| `summary-per-service.csv` | Phần A + C, trung vị 3 lần, theo `target × workload × vus` |
| `summary-all-services.csv` | Phần B, trung vị 3 lần, theo `target × cấu hình × loại request` |
| `results-per-service.csv`, `results-all-services.json` | Số từng lần chạy |
| `report.json` | Đối soát số dư, kiểm tra rút vượt số dư, thời gian chạy |
| `environment.json` | Máy, phiên bản phần mềm, commit đã đo |
| `*-cpu.csv`, `*-ledger.json`, `*.log` | Dữ liệu thô từng lượt |
