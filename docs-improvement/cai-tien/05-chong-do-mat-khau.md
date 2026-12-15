# 05. Chống dò mật khẩu

**Mảng:** bảo mật · **Đợt 2** · commit `fd089cd` (+ `f78f3a2` sửa khởi tạo)

**Kết quả:** tối đa 60 request `/auth/*`/phút mỗi IP, 5 lần sai mỗi email trong 15 phút; JWT chỉ nhận HS256. Không làm chậm (±5%, [02 §2.1](../02-ket-qua-do.md#21-từng-chức-năng)). Đợt 4 đưa bộ đếm sang Redis ([11](11-nhieu-tien-trinh-redis.md)).

Gồm 4 thay đổi nhỏ quanh đăng nhập.

## 1. Giới hạn số request `/auth/*` theo IP

**Vấn đề:** gửi bao nhiêu request đăng nhập cũng được → dò mật khẩu không giới hạn.

**Code:** guard mới `identity/presentation/http/auth-rate-limit.guard.ts`, gắn cho cả `AuthController`:

```ts
@UseGuards(AuthRateLimitGuard)
@Controller("auth")
export class AuthController { ... }
```

```ts
canActivate(context: ExecutionContext): boolean {
  const limit = this.config.authRateLimitPerMinute;
  if (limit === 0) return true;                                // 0 = tắt
  const ip = request.ip ?? request.socket?.remoteAddress ?? "unknown";
  const { count, retryAfterSeconds } = this.counter.increment(ip);
  if (count > limit) throw new RateLimitedError(retryAfterSeconds);   // 429 RATE_LIMITED
  return true;
}
```

- Đếm bằng `FixedWindowCounter` (`common/security/rate-limit/`): mỗi IP một cửa sổ 60 giây, tự dọn cửa sổ hết hạn.
- Guard chạy **trước** use case → request bị chặn không tốn bcrypt.

## 2. Khoá email sau nhiều lần sai

**Vấn đề:** kẻ tấn công đổi IP liên tục thì giới hạn theo IP không đủ.

**Code:** port mới `LoginAttemptsPort` (`assertNotLocked`, `recordFailure`, `reset`), cài trong bộ nhớ ở `infrastructure/security/in-memory-login-attempts.ts`. `LoginUseCase`:

```ts
const normalizedEmail = dto.email.trim().toLowerCase();
this.loginAttempts.assertNotLocked(normalizedEmail);       // đang khoá → 429, không chạy bcrypt
...
if (!user || !isPasswordValid) {
  this.loginAttempts.recordFailure(normalizedEmail);
  throw new InvalidCredentialsError();
}
this.loginAttempts.reset(normalizedEmail);                 // đúng → xoá bộ đếm
```

- Sai `LOGIN_MAX_FAILURES` lần (mặc định 5) trong `LOGIN_LOCK_SECONDS` (mặc định 900) → `429 TOO_MANY_LOGIN_ATTEMPTS` đến hết cửa sổ.
- Áp dụng **cả email không tồn tại** → hành vi khoá không lộ email nào có thật.
- Đánh đổi: người khác có thể cố ý nhập sai để khoá tài khoản của nạn nhân trong 15 phút.

**Sửa trong lúc làm** (`f78f3a2`): constructor có tham số `now` (để test điều khiển thời gian), Nest không inject được → app không khởi động. E2E bắt được. Đổi sang tạo bằng factory trong `identity.module.ts`.

## 3. Băm lại hash bcrypt cũ

**Vấn đề:** tài khoản tạo trước khi hạ bcrypt xuống 10 vòng vẫn giữ hash 12 vòng → đăng nhập chậm hơn email không tồn tại → vẫn đoán được (xem [01](01-bcrypt-rounds.md#hệ-quả-phụ-lộ-email-đã-đăng-ký-và-cách-chặn)).

**Code:** `PasswordHasherPort.needsRehash(hash)`, `UserRepositoryPort.updatePasswordHash(userId, hash)`. Sau khi đăng nhập đúng:

```ts
if (this.passwordHasher.needsRehash(user.passwordHash)) {
  await this.rehash(user.id, dto.password);   // lỗi ở đây bị bỏ qua, lần sau thử lại
}
```

```ts
needsRehash(passwordHash: string): boolean {
  const match = /^\$2[aby]\$(\d{2})\$/.exec(passwordHash);   // $2b$12$...
  return !match || Number(match[1]) !== this.config.bcryptRounds;
}
```

Lần đăng nhập đầu tiên sau khi đổi tốn thêm một lần băm; từ lần sau hash đã đúng số vòng.

## 4. Cố định thuật toán JWT

`jwt-token.service.ts`:

```ts
// Trước
jwt.verify(token, secret)
// Sau
jwt.verify(token, secret, { algorithms: ["HS256"] })
```

Token ký bằng thuật toán khác (kể cả cùng secret) hoặc `alg: none` → `401`.

## Cấu hình mới

| Biến | Mặc định | Ý nghĩa |
| :--- | :---: | :--- |
| `AUTH_RATE_LIMIT_PER_MINUTE` | 60 | Request `/auth/*` mỗi IP mỗi phút. `0` = tắt |
| `LOGIN_MAX_FAILURES` | 5 | Số lần sai trước khi khoá email. `0` = tắt |
| `LOGIN_LOCK_SECONDS` | 900 | Độ dài cửa sổ đếm / thời gian khoá |

Khai báo trong `common/config/security.config.ts`, kiểm tra trong `env.schema.ts`.

## Kiểm tra

| Loại | Kiểm tra |
| :--- | :--- |
| Unit | Đếm theo cửa sổ, dọn bộ nhớ; guard chặn đúng IP, `0` = tắt; khoá sau N lần (cả email không tồn tại), không chạy bcrypt khi khoá, mở lại khi hết giờ; đúng mật khẩu xoá bộ đếm; băm lại khi số vòng khác, lỗi băm lại không làm hỏng đăng nhập; JWT HS512 / `none` bị từ chối |
| E2E | 3 lần sai → lần 4 nhận `429` kèm `Retry-After`, với cả email có thật và không tồn tại |

## Giới hạn

- ~~Đếm trong bộ nhớ từng tiến trình: 3 instance → giới hạn thực gấp 3.~~ → đợt 4 đếm chung qua Redis khi đặt `REDIS_URL` ([11](11-nhieu-tien-trinh-redis.md)).
- Đứng sau proxy/load balancer phải bật `trust proxy`, nếu không mọi request cùng một IP (của proxy).
- Khi đo tải, giới hạn theo IP được tắt (`AUTH_RATE_LIMIT_PER_MINUTE=0`): k6 thay nhiều người dùng bằng 1 IP. Xem [01-cach-do.md](../01-cach-do.md).
