# Từ chối `Idempotency-Key` bị dùng lại cho một lệnh chuyển tiền khác

**Người làm:** vnzoloboy09 (Nguyễn Thành Đạt) — PR #7, nhánh `feat/idempotency-payload-check`.
**Loại cải tiến:** nghiệp vụ / tính đúng đắn. Không phải cải tiến tốc độ.

## 1. Bối cảnh

Mỗi lệnh `POST /transfers` phải gửi kèm header `Idempotency-Key`: một mã do client tự sinh cho đúng một lệnh chuyển tiền. Nếu mạng rớt và client gửi lại với cùng key, server trả lại kết quả lần đầu thay vì trừ tiền lần nữa.

## 2. Vấn đề

Server tìm lệnh cũ chỉ theo cặp (tài khoản nguồn, key), **không so nội dung**:

1. Chuyển 100 VND cho B với key `K` → thành công.
2. Gửi lệnh chuyển **900 VND** với cùng key `K` (ví dụ client bị lỗi sinh key).
3. Server trả `200`, `success: true`, kèm lệnh 100 VND cũ.

900 VND không hề được chuyển, nhưng client rất dễ hiểu nhầm là đã chuyển thành công.

## 3. Code đã thay đổi

**a) So nội dung khi gặp key cũ** — `src/modules/money-movement/application/use-cases/transfer-money.use-case.ts`:

```ts
// Trước
if (existingTransfer) {
  return { transfer: existingTransfer, isReplay: true };
}

// Sau
if (existingTransfer) {
  // Gửi lại phải là CÙNG một yêu cầu. Nếu không, client sẽ tưởng
  // một lệnh chuyển tiền chưa hề chạy là đã thành công.
  const isSameRequest =
    existingTransfer.destinationAccountId === destSnapshot.id &&
    existingTransfer.amount === command.amount &&
    (existingTransfer.description ?? null) === (command.description ?? null);
  if (!isSameRequest) {
    throw new IdempotencyKeyReusedError();   // 409 IDEMPOTENCY_KEY_REUSED
  }
  return { transfer: existingTransfer, isReplay: true };
}
```

Lỗi `IdempotencyKeyReusedError` đã có sẵn trong `src/modules/money-movement/domain/errors/money-movement.errors.ts` nhưng trước đây chưa được dùng. So với dữ liệu sẵn có trong bảng `transfers`, nên **không cần migration** và áp dụng được cho cả lệnh cũ.

**b) Cập nhật Swagger** — `transfers.controller.ts`: mô tả `409` thêm `IDEMPOTENCY_KEY_REUSED`.

**c) Test mới:**
- Unit (`test/unit/money-movement/transfer-money.use-case.spec.ts`): dùng lại key với `amount` khác hoặc `description` khác → `IdempotencyKeyReusedError`, số dư và số dòng sổ cái không đổi.
- E2E HTTP (`test/e2e/banking-http.e2e.cjs`): đổi số tiền / người nhận / mô tả → `409`; hai request đồng thời cùng key khác số tiền → một `201`, một `409`.

**Sửa thêm khi gộp nhánh** (commit `fa633fe`): bản PR so sánh `String(existingTransfer.amount) === command.amount` vì `amount` lúc chạy thực ra là `Prisma.Decimal`, dù kiểu khai báo là `string`. Nguyên nhân gốc là adapter `prisma-unit-of-work.ts` ép kiểu bằng `as unknown as`. Khi gộp, nhóm sửa adapter để đổi `Decimal` sang `string` ngay khi đọc từ DB (hàm `toTransferRecord`, `toTransactionEntryRecord`), nên use case so sánh chuỗi trực tiếp. Sửa này cũng làm integration test `banking-flow.spec.ts` (vốn fail từ trước trên `main`) chạy qua.

## 4. Kết quả

| Trường hợp | Trước | Sau |
| --- | --- | --- |
| Cùng key, đổi số tiền / người nhận / mô tả | `200` + lệnh cũ | `409 IDEMPOTENCY_KEY_REUSED`, không chuyển tiền |
| Hai request cùng lúc, cùng key, khác số tiền | `201` + `200` | `201` + `409` |
| Cùng key, nội dung y hệt | `200` | `200` (không đổi) |

Bộ test sau khi gộp toàn bộ nhánh cải tiến: unit 178/178, integration 46/46, e2e 8/8, Swagger contract đạt.

Không đo tốc độ riêng cho thay đổi này: chỉ thêm một phép so sánh trong bộ nhớ khi gặp key cũ.

## 5. Đánh đổi và giới hạn

- Server chặt hơn: client gửi lại với mô tả khác trước đây nhận `200`, giờ nhận `409`. Đây là chủ ý: yêu cầu khác thì phải dùng key mới.
- Đổi người nhận sang một số tài khoản **không tồn tại** vẫn trả `404` trước bước kiểm tra key.
- Nạp và rút tiền (`POST /accounts/:id/transactions`) vẫn **chưa có** `Idempotency-Key`: gửi lại sẽ nạp/rút hai lần.
