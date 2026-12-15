# Đo bổ sung sau đợt 3

Hai lần đo nhỏ, cùng setting Phase 1 ([01](01-cach-do.md)): Kaggle 4 vCPU, 10 s làm nóng + 60 s đo, 3 lần, lấy trung vị. Mỗi lần đo là 1 session Kaggle riêng, các phiên bản trong cùng lần đo chạy xen kẽ trên cùng máy.

| Lần đo | Câu hỏi | Notebook | Số liệu |
| :--- | :--- | :--- | :--- |
| 1 | p95 chuyển tiền tăng ở 20 VU có phải do pool 15 kết nối? | [do-pool-10-15.ipynb](notebooks/do-pool-10-15.ipynb) | [ket-qua/do-pool-10-15/](ket-qua/do-pool-10-15/) |
| 2 | Nhật ký kiểm toán và phiên đăng nhập (đợt 3) tốn bao nhiêu? | [do-chi-phi-dot-3.ipynb](notebooks/do-chi-phi-dot-3.ipynb) | [ket-qua/chi-phi-dot-3/](ket-qua/chi-phi-dot-3/) |

Cả hai lần: 90 lượt, đối soát sổ cái khớp mọi lượt, không lỗi ngoài `503` của bulkhead.

## 1. Pool 10 và 15 kết nối

Bản gốc (`c347c92`) và bản sau đợt 2 (`a60a77f`) với `DB_POOL_MAX` 10 và 15.

| Chỉ số | Bản gốc | Pool 10 | Pool 15 |
| :--- | ---: | ---: | ---: |
| transfer, 20 VU, p95 | 31,8 ms | 26,0 ms | 26,3 ms |
| transfer, đỉnh | 205,9 RPS | 214,4 | 212,4 |
| transfer_hot, 20 VU, p95 | 303,5 ms | 193,1 ms | 186,5 ms |
| transfer_hot, đỉnh | 108,3 RPS | 121,8 | 122,2 |

Kết luận:

- Pool 10 và 15 cho kết quả như nhau (lệch dưới 4%). Pool **không** phải nguyên nhân.
- Trong lần đo này bản cải tiến tốt hơn bản gốc ở mọi mức: transfer_hot p95 ở 20 VU giảm 36%, đỉnh +12%.
- Mức tăng p95 ở 20 VU thấy trong lần đo chính ([02](02-ket-qua-do.md#list-debit-transfer)) không lặp lại. Đó là dao động giữa các lần chạy, không phải lỗi của bản cải tiến.
- Giữ pool 15: không hại, và còn dư kết nối khi tải hỗn hợp.

Bài học về cách đo: cùng commit `a60a77f`, đỉnh transfer là 212 RPS ở lần đo 1 và 187 RPS ở lần đo 2. Máy Kaggle khác nhau giữa các session lệch tới ~12%, nên **chỉ so các phiên bản trong cùng một lần đo**.

## 2. Chi phí của đợt 3

`before` = `a60a77f` (trước đợt 3), `after` = `3eecb86` (có nhật ký kiểm toán và phiên đăng nhập).

| Chỉ số | before | after | Thay đổi |
| :--- | ---: | ---: | ---: |
| debit (rút cùng 1 tài khoản), đỉnh | 135,6 RPS | 112,2 | **−17%** |
| debit, 20 VU, p95 | 144,0 ms | 357,9 ms | ×2,5 |
| transfer, đỉnh | 187,1 RPS | 167,1 | −11% |
| transfer, 20 VU, p95 | 33,4 ms | 43,3 ms | +30% |
| login, 1 VU, p95 | 74,5 ms | 81,0 ms | +6,5 ms |
| login, đỉnh (bulkhead bật) | 28,2 RPS | 27,4 | −3% |

Login từ 20 VU trở lên: 80–97% request nhận `503` từ bulkhead ở cả hai bản, đúng thiết kế ([04](cai-tien/04-bulkhead-dang-nhap.md)).

Nguyên nhân:

- **debit, transfer:** câu `INSERT` nhật ký chạy sau khi đã khoá dòng tài khoản. Khoá giữ đến lúc commit, nên mỗi lệnh giữ khoá lâu hơn thêm 1 lượt gửi/nhận với DB. Rút cùng 1 tài khoản là nơi lệnh xếp hàng chờ khoá, nên chịu nặng nhất.
- **login:** thêm 1 câu tạo phiên + refresh token (~6 ms). Không đáng kể so với bcrypt.

Hướng sửa: ghi số dư, giao dịch và nhật ký trong **1 câu SQL** (CTE). Nhật ký vẫn nằm cùng transaction, nhưng thời gian giữ khoá ngắn hơn cả trước đợt 3.
