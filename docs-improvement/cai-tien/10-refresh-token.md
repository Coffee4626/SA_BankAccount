# 10. Refresh token, đăng xuất, thu hồi token

**Mảng:** bảo mật · **Đợt 3** · commit `b20445f`, `8a34f36`, `c1292f9`, `86f57fe`

**Kết quả:** token lộ dùng được tối đa 15 phút; đăng xuất chặn ngay; dùng lại refresh token cũ → thu hồi cả phiên. Đăng nhập thêm ~6 ms ([02 §3.1](../02-ket-qua-do.md#31-chi-phí-bản-đầu)).

## Vấn đề

| Phase 1 | Hệ quả |
| :--- | :--- |
| Chỉ có access token, sống 60 phút | Token bị lộ thì kẻ gian dùng được đến hết 60 phút |
| Không có đăng xuất | Đăng xuất phía client chỉ xoá token trên máy; ai giữ bản sao vẫn dùng được |
| Không có refresh | Muốn token ngắn hạn thì người dùng phải đăng nhập lại liên tục (mỗi lần tốn bcrypt) |

## Thiết kế

| Câu hỏi | Chọn | Vì sao |
| :--- | :--- | :--- |
| Access token | JWT, mặc định **15 phút**, thêm claim `sid` (id phiên) | Lộ thì chỉ dùng được tối đa 15 phút; `sid` để thu hồi theo phiên |
| Refresh token | 32 byte ngẫu nhiên, DB chỉ lưu **SHA-256** | Lộ bảng DB không lấy được token dùng ngay |
| Dùng lại refresh token | Mỗi token **dùng 1 lần**, đổi xong cấp token mới | Token cũ bị lộ không còn giá trị |
| Token đã dùng bị gửi lại | **Thu hồi cả phiên** (`REUSE_DETECTED`) | Có 2 bên giữ cùng token: không biết ai là chủ, buộc cả hai đăng nhập lại |
| Chặn access token sau đăng xuất | Danh sách phiên bị thu hồi **trong bộ nhớ**, giữ đến khi access token hết hạn | Không thêm câu truy vấn DB vào mọi request |
| Khởi động lại tiến trình | Nạp lại các phiên bị thu hồi trong 15 phút gần nhất từ DB | Restart không làm token đã đăng xuất dùng lại được |
| Token cũ không có `sid` | Vẫn nhận đến khi hết hạn | Triển khai không làm người đang đăng nhập bị văng ra |

API mới:

| Route | Cần access token | Làm gì |
| :--- | :---: | :--- |
| `POST /auth/login` | | Trả thêm `refreshToken`, `refreshTokenExpiresAt` |
| `POST /auth/refresh` | | `{ refreshToken }` → cặp token mới. Sai, hết hạn, đã dùng → `401 INVALID_REFRESH_TOKEN` |
| `POST /auth/logout` | ✓ | Thu hồi phiên hiện tại |
| `POST /auth/logout-all` | ✓ | Thu hồi mọi phiên của user (mọi thiết bị) |

Cấu hình: `JWT_ACCESS_TTL` mặc định 60m → **15m**, kiểm định dạng lúc khởi động (`900`, `15m`, `2h`); `JWT_REFRESH_TTL_DAYS` mới, mặc định 7.

## Code thay đổi

**DB**: migration `20261212110000_add_auth_sessions`: bảng `auth_sessions` (1 lần đăng nhập = 1 phiên, có IP, User-Agent, lý do thu hồi) và `refresh_tokens` (`token_hash` unique, `expires_at`, `used_at`). Cả hai xoá theo user (`ON DELETE CASCADE`).

**Đổi token**: `prisma-session.repository.ts`. Một câu `UPDATE` vừa kiểm vừa đánh dấu, nên hai request cùng token không thể cùng thành công:

```ts
const rows = await tx.$queryRaw`
  UPDATE refresh_tokens rt SET used_at = now()
  FROM auth_sessions s
  WHERE rt.token_hash = ${oldHash} AND rt.used_at IS NULL AND rt.expires_at > now()
    AND s.id = rt.session_id AND s.revoked_at IS NULL
  RETURNING rt.session_id AS "sessionId", s.user_id AS "userId"`;
if (rows[0]) { /* tạo token mới cùng phiên */ return { status: "ROTATED", ...rows[0] }; }
const existing = await tx.refreshToken.findUnique({ where: { tokenHash: oldHash } });
if (existing?.usedAt) return { status: "REUSED", sessionId: existing.sessionId };
return { status: "INVALID" };
```

**Phát hiện dùng lại**: `refresh-session.use-case.ts`:

```ts
const { result, pair } = await this.issuer.rotate(command.refreshToken);
if (result.status === "ROTATED" && pair) return pair;
if (result.status === "REUSED") {
  await this.sessions.revokeById(result.sessionId, "REUSE_DETECTED");
  this.revoked.add(result.sessionId);          // access token của phiên bị chặn ngay
}
throw new InvalidRefreshTokenError();
```

**Kiểm access token**: `jwt-token.service.ts`, sau khi kiểm chữ ký:

```ts
const sid = typeof payload.sid === "string" ? payload.sid : undefined;
if (sid && this.revoked.has(sid)) throw new UnauthorizedError("INVALID_TOKEN");   // tra Map, không tốn DB
```

## Giới hạn

- ~~Danh sách phiên bị thu hồi nằm trong bộ nhớ từng tiến trình: đăng xuất ở instance A, instance B vẫn nhận access token đến khi hết hạn.~~ → đợt 4 đồng bộ qua Redis pub/sub ([11](11-nhieu-tien-trinh-redis.md)).
- Client tự gửi lại `/auth/refresh` (mạng rớt sau khi server đã đổi) sẽ bị coi là dùng lại và mất phiên. Chọn chặt thay vì cho phép vài giây trùng lặp.

## Kiểm tra

| Test | Kiểm gì |
| :--- | :--- |
| Unit `session.use-cases.spec.ts` | Đổi token, dùng lại → thu hồi phiên, đăng xuất 1 phiên và mọi phiên, danh sách thu hồi tự quên sau TTL |
| Unit `jwt-algorithm.spec.ts` | Token có `sid` của phiên bị thu hồi bị từ chối dù còn hạn |
| Integration (PostgreSQL thật) | DB chỉ có hash. 2 request refresh cùng token đồng thời: đúng 1 thành công. Đăng xuất 1 phiên, phiên khác vẫn dùng được |
| E2E | login → refresh → logout → `401` cho cả access token cũ và mới; dùng lại refresh token → mất phiên |
| Swagger contract | 12 route; `/auth/logout*` yêu cầu bearer, các route `/auth` khác public |
