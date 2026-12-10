# Nâng cấp: từ chối `Idempotency-Key` bị dùng lại cho yêu cầu khác

## Vấn đề

`POST /transfers` tìm giao dịch cũ chỉ theo cặp (tài khoản nguồn, key), không so sánh nội dung. Nếu client dùng lại key cho một lệnh **khác** (khác số tiền, người nhận hoặc mô tả), server trả `200 OK` kèm giao dịch cũ.

Ví dụ đo trên mã trước khi sửa: sau khi chuyển 100 VND, gửi lệnh chuyển 900 VND với cùng key. Server trả `200`, `success: true`, `amount: "100"`. Số dư không bị trừ thêm, nhưng client dễ hiểu là 900 VND đã được chuyển.

## Thay đổi

- Khi tìm thấy key cũ, `TransferMoneyUseCase` đối chiếu tài khoản đích, `amount` và `description`. Khác bất kỳ trường nào trả `409 IDEMPOTENCY_KEY_REUSED`.
- Gửi lại đúng nội dung vẫn trả `200` và giao dịch cũ, kể cả khi tài khoản đã đóng.
- So sánh trực tiếp với dữ liệu đã lưu trong bảng `transfers`, nên không cần thêm cột mã băm hay migration, và áp dụng được cho giao dịch cũ.

## Kiểm chứng (11/12/2026, PostgreSQL 15, máy cục bộ)

Hai test HTTP mới trong `test/e2e/banking-http.e2e.cjs` chạy với server và database thật:

| Test HTTP | Trước khi sửa | Sau khi sửa |
| --- | --- | --- |
| Cùng key, đổi số tiền / người nhận / mô tả | Thất bại: nhận `200` thay vì `409` | Đạt |
| Hai lệnh đồng thời cùng key, khác số tiền | Thất bại: `201` + `200` | Đạt: `201` + `409` |

| Bộ test sau khi sửa | Kết quả |
| --- | --- |
| Unit | 174/174 đạt |
| E2E HTTP | 8/8 đạt |
| Swagger contract | Đạt |
| Integration | 45/46 đạt |

Test integration còn lại (`banking-flow.spec.ts`, so sánh `Decimal` với chuỗi) đã thất bại từ trước thay đổi này.

Chạy lại (cần database có tên kết thúc bằng `_test`):

```bash
DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/bank_test npm run test:e2e
```

## Giới hạn

- Đổi người nhận sang số tài khoản không tồn tại vẫn trả `404` trước bước kiểm tra key.
- Nạp và rút tiền vẫn chưa có `Idempotency-Key`.
