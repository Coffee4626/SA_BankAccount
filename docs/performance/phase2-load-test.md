# Kiểm thử tải Pha 2

Phép đo chạy song song qua cả 9 endpoint nghiệp vụ trên Kaggle **4 vCPU**, với **72 VU từ 16 IP nguồn**. Mỗi cấu hình có 3 lượt, mỗi lượt làm nóng 10 giây và đo 60 giây. Tất cả cấu hình đều tắt rate limit. [Notebook Kaggle](https://www.kaggle.com/code/binhanyb/bank-bcrypt-queue-matrix-261208-011913)

Để chạy lại, mở [notebook Pha 2 trong repo](phase2-kaggle-load-test.ipynb) trên Kaggle và đặt `COMMIT` thành SHA đã push chứa bulkhead, queue và kịch bản k6.

## 1. Baseline

**Baseline** là mốc đo hệ thống cũ dưới cùng tải song song, với **bulkhead, rate limit và queue đều tắt**.

| Kết quả baseline | Giá trị |
| :--- | ---: |
| Identity thành công/giây | 8,57 |
| Accounts thành công/giây | 92,29 |
| Money Movement thành công/giây | 35,75 |
| **Tổng thành công/giây** | **136,72** |
| Tỷ lệ thành công toàn hệ thống | 100% |
| p95 login (ms) | 2.953,55 |
| p95 chuyển tiền (ms) | 1.509,49 |

## 2. Bulkhead và queue

Bulkhead giới hạn 2, 5 hoặc 10 tác vụ bcrypt đồng thời. Queue khi bật có 4 chỗ chờ và thời gian chờ tối đa 500 ms. p95 tính trên request thành công.

| Cấu hình | Identity thành công/giây | Money Movement thành công/giây | Tổng thành công/giây | p95 login (ms) | p95 chuyển tiền (ms) |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Baseline | 8,57 | 35,75 | 136,72 | 2.953,55 | 1.509,49 |
| Bulkhead 2 | 5,31 | 59,17 | 210,96 | 532,78 | 608,03 |
| Bulkhead 2 + queue | 5,53 | **62,49** | **222,22** | 950,28 | **544,55** |
| Bulkhead 5 | 8,25 | 38,51 | 145,64 | 1.040,66 | 1.396,39 |
| Bulkhead 5 + queue | 8,19 | 40,51 | 150,32 | 1.403,90 | 1.326,18 |
| Bulkhead 10 | 8,59 | 36,25 | 136,22 | 1.518,58 | 1.459,41 |
| Bulkhead 10 + queue | 8,67 | 36,74 | 138,20 | 1.855,22 | 1.543,06 |

## 3. Kết luận

**Bulkhead 2 + queue** cho kết quả tốt nhất nếu ưu tiên giao dịch. So với baseline, throughput thành công toàn hệ thống tăng **63%** và p95 chuyển tiền giảm **64%**, từ 1.509,49 xuống 544,55 ms.

Nếu ưu tiên đăng nhập và đăng ký, **bulkhead 5 không queue** giữ khoảng **96% throughput Identity** của baseline. Ở cùng mức bulkhead, thêm queue làm p95 login tăng và throughput Identity chỉ thay đổi nhẹ.
