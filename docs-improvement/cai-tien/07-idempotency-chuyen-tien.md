# 07. Chặn dùng lại `Idempotency-Key` cho lệnh chuyển tiền khác

**Mảng:** nghiệp vụ · **Đợt 1** · commit `d1e0a16`, `916fdbf`

**Kết quả:** cùng key, khác nội dung → `409 IDEMPOTENCY_KEY_REUSED`, không chuyển. Integration test fail sẵn của Phase 1 chạy qua.

## Vấn đề

`POST /transfers` kèm header `Idempotency-Key`. Gửi lại cùng key → server trả kết quả lần đầu, không trừ tiền lần hai.

Nhưng server chỉ tìm theo (tài khoản nguồn, key), không so nội dung:

1. Chuyển 100 VND, key `K` → thành công.
2. Chuyển **900 VND**, cùng key `K`.
3. Server trả `200`, `success: true`, kèm lệnh 100 VND cũ.

900 VND không hề chuyển, nhưng client dễ hiểu là đã thành công.

## Code thay đổi

`money-movement/application/use-cases/transfer-money.use-case.ts`:

```ts
// Trước
if (existingTransfer) {
  return { transfer: existingTransfer, isReplay: true };
}

// Sau
if (existingTransfer) {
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

- `IdempotencyKeyReusedError` có sẵn trong `domain/errors` nhưng trước đây chưa dùng.
- So với cột sẵn có trong bảng `transfers` → không cần migration, áp dụng cả lệnh cũ.
- Swagger (`transfers.controller.ts`): `409` thêm `IDEMPOTENCY_KEY_REUSED`.

**Test mới:**
- Unit (`transfer-money.use-case.spec.ts`): đổi `amount` hoặc `description` → lỗi, số dư và sổ cái không đổi.
- E2E (`banking-http.e2e.cjs`): đổi số tiền/người nhận/mô tả → `409`; 2 request cùng lúc, cùng key, khác số tiền → `201` + `409`.

**Sửa kiểu số tiền** (`916fdbf`): bản đầu so `String(existingTransfer.amount)` vì `amount` lúc chạy là `Prisma.Decimal` dù khai báo `string` (adapter ép kiểu `as unknown as`). Đã sửa adapter đổi sang `string` khi đọc DB → use case so chuỗi trực tiếp. Sửa này cũng làm `banking-flow.spec.ts` (fail sẵn trên `main`) chạy qua.

## Kết quả

| Trường hợp | Trước | Sau |
| --- | --- | --- |
| Cùng key, khác số tiền / người nhận / mô tả | `200` + lệnh cũ | `409`, không chuyển tiền |
| 2 request cùng lúc, cùng key, khác số tiền | `201` + `200` | `201` + `409` |
| Cùng key, nội dung y hệt | `200` | `200` |

Không đo tốc độ: chỉ thêm một phép so sánh khi gặp key cũ.

## Giới hạn

- Chặt hơn: gửi lại với mô tả khác giờ nhận `409`. Đây là chủ ý: yêu cầu khác phải dùng key mới.
- Người nhận là số tài khoản không tồn tại → vẫn `404` trước bước kiểm tra key.
- Nạp/rút chưa có `Idempotency-Key` → đã làm ở đợt 2 ([08](08-idempotency-nap-rut.md)).
