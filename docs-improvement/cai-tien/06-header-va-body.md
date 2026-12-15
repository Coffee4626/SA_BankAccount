# 06. Header bảo mật, giới hạn body, `Retry-After`, kiểm tra cấu hình

**Mảng:** bảo mật, cấu hình · **Đợt 2** · commit `ce575d0`, `2f48c10`, `fd089cd`

**Kết quả:** body lớn trả `413` thay `500`; không lộ `X-Powered-By`; `429`, `503` có `Retry-After`; cấu hình sai không khởi động. Không làm chậm (±5%).

## 1. Header bảo mật (helmet)

**Vấn đề:** response lộ `X-Powered-By: Express`, thiếu các header chống sniff MIME, nhúng iframe, ép HTTPS.

**Code**: `src/main.ts`:

```ts
app.use(
  helmet({
    // Swagger UI (chỉ có ngoài production) cần script inline nên chỉ bật CSP ở production.
    contentSecurityPolicy: process.env.NODE_ENV === "production" ? undefined : false,
  }),
);
```

Thêm dependency `helmet`.

## 2. Giới hạn body và trả đúng 413

**Vấn đề:** body trên 100 KB (mặc định Express) làm bản gốc trả **500**. Lỗi từ body-parser không phải `HttpException` nên rơi vào nhánh "lỗi lạ".

| Request tới bản gốc `c347c92` | Kết quả |
| :--- | :--- |
| JSON sai cú pháp | `400` (đúng) |
| Body 200 KB | **`500`** |

**Code:**

`src/main.ts`: API chỉ nhận JSON nhỏ:

```ts
app.useBodyParser("json", { limit: "16kb" });
```

`common/http/filters/global-exception.filter.ts`: lỗi 4xx từ middleware giữ nguyên mã:

```ts
const httpError = exception as { status?: unknown; expose?: unknown; message?: unknown };
if (typeof httpError?.status === "number" && httpError.status >= 400 && httpError.status < 500
    && httpError.expose === true) {                // http-errors: message an toàn để trả về
  response.status(httpError.status).json({
    success: false,
    error: { code: httpError.status === 413 ? "PAYLOAD_TOO_LARGE" : "BAD_REQUEST", message: String(httpError.message) },
    meta: { requestId },
  });
  return;
}
```

Lỗi có `status` nhưng `expose = false` vẫn là `500` và không lộ message.

## 3. `Retry-After` cho `429` và `503`

`AppError` có thêm `retryAfterSeconds?`. Filter gửi header khi có giá trị:

```ts
if (exception.retryAfterSeconds !== undefined) {
  response.setHeader("Retry-After", String(Math.max(1, Math.ceil(exception.retryAfterSeconds))));
}
```

| Lỗi | `Retry-After` |
| :--- | :--- |
| `429 RATE_LIMITED` | Số giây đến hết cửa sổ 60 s của IP |
| `429 TOO_MANY_LOGIN_ATTEMPTS` | Số giây đến khi email hết khoá |
| `503 AUTH_CAPACITY_EXCEEDED` (bulkhead) | 1 |

## 4. Kiểm tra `DB_POOL_MAX` lúc khởi động

Trước: `Number(process.env.DB_POOL_MAX ?? 15)` trong `prisma.service.ts`, `DB_POOL_MAX=abc` → `NaN`.

Sau: khai báo trong `env.schema.ts` (`@IsInt() @Min(1) @Max(97)`, mặc định 15), đọc qua `ConfigService` (`database.poolMax`). Sai → app dừng ngay khi khởi động.

## CORS

Không đổi. Nest không bật CORS mặc định → trình duyệt ở domain khác không gọi được API. Đây đã là cấu hình an toàn.

## Kiểm tra

| Loại | Kiểm tra |
| :--- | :--- |
| Unit | Filter: `Retry-After` làm tròn lên, có/không có; lỗi 413 giữ mã; lỗi `expose = false` vẫn 500 |
| E2E | Có `X-Content-Type-Options: nosniff`, `Strict-Transport-Security`, không có `X-Powered-By`; body 20 KB → `413 PAYLOAD_TOO_LARGE`; JSON sai → `400` |
| Swagger contract | Đạt (test được bổ sung cấu hình cho guard mới) |
