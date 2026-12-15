# 11. Nhiều tiến trình API, trạng thái dùng chung qua Redis

**Mảng:** chịu tải, bảo mật · **Đợt 4** · commit `4d00667`, `9daefb6`, `3952387`, `71d9f2e`, `f7856fc`

**Kết quả:** giới hạn đăng nhập, khoá email, phiên thu hồi đúng trên mọi tiến trình. 2 tiến trình: xem danh sách +49%, chuyển tiền +40% ở 100 VU, tải hỗn hợp +7%. 4 tiến trình làm tải hỗn hợp chậm đi, nên mặc định là 2 ([02 §4](../02-ket-qua-do.md#4-đợt-4)).

## Vấn đề

| Hiện trạng sau đợt 3 | Hệ quả |
| :--- | :--- |
| API chạy 1 tiến trình Node | list, transfer kín 1 lõi CPU (≈100%) trong khi máy có 4 lõi ([02 §2.1](../02-ket-qua-do.md#21-từng-chức-năng)) |
| Giới hạn `/auth/*` theo IP đếm trong bộ nhớ | N tiến trình → giới hạn thực N × 60 request/phút |
| Khoá email sau 5 lần sai đếm trong bộ nhớ | Sai ở tiến trình A, tiến trình B không biết → dò được N × 5 lần |
| Danh sách phiên thu hồi trong bộ nhớ | Đăng xuất ở A, access token vẫn dùng được ở B đến khi hết hạn |

Muốn chạy nhiều tiến trình thì phải đưa 3 trạng thái này ra ngoài trước, nếu không thì vá hiệu năng nhưng mở lỗ bảo mật.

## Thiết kế

| Câu hỏi | Chọn | Vì sao |
| :--- | :--- | :--- |
| Chạy nhiều tiến trình | Node `cluster`, `API_WORKERS` tiến trình con dùng chung cổng | Không cần load balancer riêng. Kernel chia kết nối |
| Đếm giới hạn IP, khoá email | Redis `INCR` + `PEXPIRE` trong 1 lệnh Lua | Nguyên tử: 2 tiến trình cùng tăng không mất lần đếm, key luôn có hạn |
| Phiên thu hồi | Mỗi tiến trình giữ Map, đồng bộ qua Redis **pub/sub** | Kiểm token ở mọi request vẫn chỉ tra Map, không thêm lượt gọi mạng |
| Tiến trình mới khởi động | Subscribe trước, rồi nạp phiên thu hồi từ PostgreSQL | Không lọt phiên nào thu hồi trong lúc khởi động |
| Redis lỗi, chậm quá 500 ms | Giới hạn, khoá email: **cho qua** và ghi log | Redis hỏng không được chặn mọi người đăng nhập. Bulkhead bcrypt vẫn giới hạn số phép băm |
| Key khoá email | SHA-256 của email | Redis không giữ email dạng rõ |
| Bulkhead bcrypt | Giữ **riêng từng tiến trình** | Bảo vệ CPU của chính tiến trình đó. Tổng = `API_WORKERS` × `BCRYPT_MAX_CONCURRENT`, nên giữ ≤ 2 trên máy 4 lõi (xem Kết quả đo) |
| Không đặt `REDIS_URL` | Giữ trong bộ nhớ như cũ | Chạy dev, test 1 tiến trình không cần Redis |

Cấu hình mới:

| Biến | Mặc định | Kiểm lúc khởi động |
| :--- | :--- | :--- |
| `API_WORKERS` | 1 | 1–32. `> 1` mà thiếu `REDIS_URL` → không khởi động |
| `REDIS_URL` | trống | `redis://` hoặc `rediss://` |
| `DB_POOL_MAX` | 15 | `API_WORKERS` × `DB_POOL_MAX` ≤ 97 |

`docker-compose.yml` thêm service `redis` và chạy 2 tiến trình, mỗi tiến trình 1 phép bcrypt (ban đầu là 4 tiến trình; đổi sau lần đo 6).

## Code thay đổi

**Bộ đếm dùng chung**: `common/security/rate-limit/window-counter.ts`:

```ts
// INCR và đặt hạn trong 1 lệnh: không mất lần đếm, key không kẹt vô hạn
const INCREMENT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then redis.call('PEXPIRE', KEYS[1], ARGV[1]); ttl = tonumber(ARGV[1]) end
return {count, ttl}`;

async increment(key: string): Promise<WindowCount> {
  try {
    const [count, ttl] = await this.redis.eval(INCREMENT_SCRIPT, 1, this.prefix + key, this.windowMs);
    return { count, retryAfterSeconds: ttl / 1000 };
  } catch (error) {
    this.onError(error);                 // ghi log
    return { count: 0, retryAfterSeconds: 0 };   // cho qua
  }
}
```

`LoginAttemptsPort` và `AuthRateLimitGuard` chuyển sang async, nhận bộ đếm qua DI. `IdentityModule` chọn Redis hay bộ nhớ theo `REDIS_URL`.

**Phiên thu hồi**: `identity/infrastructure/security/broadcast-revoked-sessions.ts`:

```ts
add(sessionId: string): void {
  this.local.add(sessionId);                                     // tiến trình này chặn ngay
  this.publisher.publish(REVOKED_SESSIONS_CHANNEL, sessionId);   // các tiến trình khác thêm vào Map
}
has(sessionId: string): boolean {
  return this.local.has(sessionId);                              // không gọi Redis
}
```

**Cluster**: `src/cluster.ts`, gọi từ `main.ts`:

| Tình huống | Xử lý |
| :--- | :--- |
| Khởi động | Tiến trình chính kiểm cấu hình, lỗi thì dừng ngay, không fork |
| Tiến trình con chết sau khi chạy ổn | Fork lại |
| Tiến trình con chết trong 10 s đầu | Dừng cả cụm, mã thoát 1 (tránh fork lặp vô hạn khi DB/Redis không tới được) |
| `SIGTERM`, `SIGINT` | Chuyển cho các con, đợi con đóng DB và Redis rồi thoát |

## Giới hạn

- Thu hồi phiên lan qua pub/sub, trễ dưới 1 ms trong cùng máy. Redis mất kết nối đúng lúc đó: tiến trình khác chỉ biết khi khởi động lại; token tự hết hạn sau tối đa 15 phút.
- Redis trở thành thành phần bắt buộc khi chạy nhiều tiến trình. Hiện 1 node, không lưu xuống đĩa. Mất Redis chỉ mất bộ đếm đang chạy.
- 2 tiến trình × pool 15 = 30 kết nối. Instance thứ 4 cùng cấu hình sẽ vượt 97 → cần PgBouncer ([03 §2](../03-huong-phat-trien.md#2-việc-tiếp-theo)).
- Bulkhead không dùng chung: đổi `API_WORKERS` phải tự chia lại `BCRYPT_MAX_CONCURRENT`.
- Nhiều lệnh ghi vào cùng một tài khoản: p95 dài ra 1,5–2,8 lần so với 1 tiến trình, vì nhiều kết nối cùng chờ khoá một dòng.

## Kiểm tra

| Test | Kiểm gì |
| :--- | :--- |
| Unit `env.schema.spec.ts` | `API_WORKERS > 1` thiếu Redis, vượt 97 kết nối, `REDIS_URL` sai → không khởi động |
| Unit `auth-rate-limit.guard.spec.ts` | Giới hạn theo IP; `0` = tắt; bộ đếm trả 0 (Redis lỗi) → cho qua |
| Integration `redis/shared-state.spec.ts` (Redis thật) | 2 client tăng song song 100 lần: đếm đủ 1..100, có hạn. Sai ở A → khoá ở B. Redis chết: cho qua, không treo. Thu hồi ở A → B chặn |
| E2E `E2E_WORKERS=2` | Chạy cả 15 test trên cụm 2 tiến trình. Cluster chia request luân phiên, nên test khoá đăng nhập và đăng xuất chỉ qua khi trạng thái thật sự dùng chung |
| Thử tay | Thiếu Redis → báo lỗi cấu hình. Redis sai cổng → cụm dừng, mã 1. Kill 1 con → fork lại, API vẫn trả lời. `SIGTERM` → thoát 0 |

## Kết quả đo

Đợt 4 được đo hai lần trên setting Phase 1. Lần đo 5 so 4 tiến trình với 1 tiến trình; lần đo 6 thêm 2 tiến trình và 4 tiến trình pool 4 để chọn cấu hình. Chi tiết ở [02 §4](../02-ket-qua-do.md#4-đợt-4).

Đo từng chức năng, mọi chức năng trước kẹt ở 1 lõi đều tăng (Hình 1). Chức năng nghẽn ở khoá dòng (rút, chuyển vào cùng một tài khoản) không tăng mức cao nhất mà dài đuôi p95.

![Hình 1](../images/hinh-dot-4-chuc-nang.png)

**Hình 1: 4 tiến trình, từng chức năng (lần đo 5).** (a) Mức cao nhất. (b) p95 ở 50 người dùng; đỏ là chậm hơn. (c) CPU của API ở 100 người dùng.

Khi 10 chức năng chạy cùng lúc, 4 tiến trình chậm hơn 1 tiến trình (Hình 2): bulkhead tính riêng từng tiến trình nên số phép bcrypt chạy cùng lúc tăng 4 lần, lấy CPU của PostgreSQL.

![Hình 2](../images/hinh-dot-4-toan-he-thong.png)

**Hình 2: 4 tiến trình, toàn hệ thống (lần đo 5).** (a) Theo nhóm chức năng. (b) Nạp, rút, chuyển giảm khi tổng số phép bcrypt tăng.

Lần đo 6 giữ tổng số phép bcrypt bằng 1 tiến trình bằng cách chạy 2 tiến trình, mỗi tiến trình 1 phép (Hình 3). Cấu hình này nhanh hơn 1 tiến trình ở mọi nhóm chức năng, nên được chọn làm mặc định.

![Hình 3](../images/hinh-dot-4-so-tien-trinh.png)

**Hình 3: Chọn số tiến trình (lần đo 6).** (a) Từng chức năng ở 100 người dùng. (b) p95 khi mọi người rút cùng một tài khoản. (c) Toàn hệ thống cùng lúc.

| Cấu hình | list, 100 VU | transfer, 100 VU | Tải hỗn hợp: nạp + rút + chuyển | Tải hỗn hợp: tổng |
| :--- | ---: | ---: | ---: | ---: |
| 1 tiến trình (hết đợt 3) | 501 | 281 | 46,6 | 295,7 |
| **2 tiến trình** | 747 (+49%) | **394 (+40%)** | **49,9 (+7%)** | **316,9 (+7%)** |
| 4 tiến trình | **772 (+54%)** | 369 (+31%) | 26,5 (−43%) | 265,6 (−10%) |
| 4 tiến trình, pool 4 | 758 (+51%) | 373 (+33%) | 37,6 (−19%) | 246,5 (−17%) |
