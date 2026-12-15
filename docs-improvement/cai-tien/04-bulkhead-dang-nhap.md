# 04. Bulkhead: giới hạn số phép bcrypt chạy cùng lúc

**Mảng:** chịu tải · **Đợt 1**, mặc định chốt lại ở đợt 2 · commit `0028b05`

**Kết quả:** toàn hệ thống cùng lúc, bật bulkhead → xem tài khoản, nạp/rút/chuyển tăng 35–50% so với tắt; p95 xem danh sách giảm một nửa. Đổi lại login thành công giảm từ 27,5 xuống 15 lần/giây ([02 §2.2](../02-ket-qua-do.md#22-toàn-hệ-thống-cùng-lúc)).

## Vấn đề

bcrypt (đăng nhập, đăng ký) ăn gần hết 4 lõi CPU khi nhiều người đăng nhập cùng lúc. Xem tài khoản, chuyển tiền chậm theo dù không dính tới mật khẩu.

Cách làm: chỉ cho tối đa **N** phép bcrypt chạy cùng lúc. Request thứ N+1 vào hàng đợi (nếu bật) hoặc nhận `503` ngay. CPU còn lại dành cho chức năng khác.

## Code thay đổi

**Hàng đợi trong `BcryptPasswordHasher`**: `identity/infrastructure/security/bcrypt-password-hasher.ts`. `hash` và `compare` cùng đi qua `run`:

```ts
// Trước
async compare(plainPassword: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(plainPassword, passwordHash);
}

// Sau
async compare(plainPassword: string, passwordHash: string): Promise<boolean> {
  return this.run(() => bcrypt.compare(plainPassword, passwordHash));
}

private async run<T>(operation: () => Promise<T>): Promise<T> {
  const limit = this.config.bcryptMaxConcurrent;
  if (limit === 0) return operation();          // 0 = tắt
  if (this.activeOperations < limit) {
    this.activeOperations++;                     // còn chỗ → chạy
  } else {
    await this.waitForSlot();                    // hết chỗ → chờ hoặc 503
  }
  try {
    return await operation();
  } finally {
    this.releaseSlot();                          // nhường cho người chờ lâu nhất
  }
}
```

- `waitForSlot`: hàng đợi đầy → `503` ngay; chờ quá `BCRYPT_QUEUE_TIMEOUT_MS` → `503`.
- `releaseSlot`: trao chỗ cho người chờ lâu nhất, request mới không chen ngang được.

**Lỗi mới**: `identity/domain/errors/identity.errors.ts`:

```ts
export class AuthCapacityExceededError extends AppError {
  readonly errorCode = "AUTH_CAPACITY_EXCEEDED";
  readonly httpStatus = 503;
}
```

**Biến cấu hình mới**: `env.schema.ts`, `app.config.ts`, `.env.example`, `docker-compose.yml`:

| Biến | Mặc định | Ý nghĩa |
| :--- | :---: | :--- |
| `BCRYPT_MAX_CONCURRENT` | 2 | Số phép bcrypt cùng lúc, mỗi tiến trình. `0` = tắt |
| `BCRYPT_MAX_QUEUE` | 4 (ban đầu 0, đổi sau khi đo lại) | Chỗ trong hàng đợi. `0` = không chờ, hết chỗ là `503` |
| `BCRYPT_QUEUE_TIMEOUT_MS` | 500 | Chờ quá mức này → `503` |

**Test:** 3 unit test mới trong `bcrypt-password-hasher.spec.ts` (giới hạn chung cho hash và compare; trao chỗ đúng thứ tự; loại request quá hạn).

**Kịch bản đo** `test/performance/kaggle-all-services.js` viết cùng cải tiến này, dùng làm phần B của [bộ đo chung](../01-cach-do.md).

**Hoàn thiện** (`da82fba`): 2 integration test tạo hasher với `{ bcryptRounds: 4 }`, thiếu 3 biến mới → mọi phép băm trả `503`. Đã truyền đủ, tắt bulkhead trong test.

## Đo ban đầu (chọn N)

72 VU, 9 endpoint song song, 16 IP nguồn, Kaggle 4 vCPU. 3 lần × (10 s làm nóng + 60 s đo). Rate limit tắt. Notebook: [do-bulkhead-ban-dau.ipynb](../notebooks/do-bulkhead-ban-dau.ipynb).

> Đo khi code còn bcrypt 12 (trước cải tiến [01](01-bcrypt-rounds.md)). Sau khi hạ còn 10 vòng, bcrypt nhanh gấp ~4 → mức N tối ưu có thể khác. Đo lại: [02 §2](../02-ket-qua-do.md#2-đợt-1-và-đợt-2).

Hàng đợi khi bật: 4 chỗ, chờ tối đa 500 ms. p95 tính trên request thành công.

| Cấu hình | Identity /s | Money Movement /s | Tổng /s | p95 login (ms) | p95 chuyển tiền (ms) |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Không bulkhead | 8,57 | 35,75 | 136,72 | 2.953,55 | 1.509,49 |
| Bulkhead 2 | 5,31 | 59,17 | 210,96 | 532,78 | 608,03 |
| Bulkhead 2 + hàng đợi | 5,53 | **62,49** | **222,22** | 950,28 | **544,55** |
| Bulkhead 5 | 8,25 | 38,51 | 145,64 | 1.040,66 | 1.396,39 |
| Bulkhead 5 + hàng đợi | 8,19 | 40,51 | 150,32 | 1.403,90 | 1.326,18 |
| Bulkhead 10 | 8,59 | 36,25 | 136,22 | 1.518,58 | 1.459,41 |
| Bulkhead 10 + hàng đợi | 8,67 | 36,74 | 138,20 | 1.855,22 | 1.543,06 |

(Không bulkhead: Accounts 92,29/s, thành công 100%.)

- **Ưu tiên giao dịch → bulkhead 2 + hàng đợi:** tổng +63%, p95 chuyển tiền −64% (1.509 → 545 ms). Đổi lại Identity −35%.
- **Ưu tiên đăng nhập → bulkhead 5, không hàng đợi:** giữ ~96% Identity.
- Thêm hàng đợi làm p95 login tăng, Identity gần như không đổi.

## Đo lại trên setting Phase 1

Trên setting Phase 1, khi 10 chức năng chạy cùng lúc, bulkhead giữ CPU cho các chức năng khác (Hình 1). Tắt bulkhead, bcrypt chiếm CPU và tổng request thành công chỉ đạt 183/s; bật với hàng đợi 4, tổng đạt 239/s.

![Hình 1](../images/hinh-dot-1-toan-he-thong.png)

**Hình 1: Toàn hệ thống cùng lúc (lần đo 1).** (a) Từng chức năng, bản gốc so với đợt 2. (b) Tổng theo cấu hình bulkhead.

## Giới hạn

- **Mặc định từ chối nhiều.** Giới hạn 2, không hàng đợi → người thứ 3 đăng nhập cùng lúc nhận `503`. Đo lại: 5 VU chỉ đăng nhập → 43% bị `503`.
- ~~Mặc định khác khuyến nghị~~ → đo lại toàn bộ ([02 §2.3](../02-ket-qua-do.md#23-chốt-mặc-định-bulkhead)): hàng đợi 4 hơn hàng đợi 0 ở mọi chức năng (tổng +3,9%, login +10%, 503 −17%). Đã đổi mặc định `BCRYPT_MAX_QUEUE` 0 → 4.
- **Chỉ có đăng nhập thì bulkhead thiệt.** Đỉnh login 22/s khi bật, 43/s khi tắt.
- ~~`503` chưa có `Retry-After`~~ → đợt 2 trả `Retry-After: 1` ([06](06-header-va-body.md)).
- Giới hạn theo từng tiến trình: 3 instance → tổng 3 × N. Đợt 4 giữ nguyên có chủ ý: bulkhead bảo vệ CPU của chính tiến trình đó ([11](11-nhieu-tien-trinh-redis.md)).
