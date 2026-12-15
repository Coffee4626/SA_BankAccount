# 01. bcrypt: 12 → 10 vòng

**Mảng:** tốc độ, bảo mật · **Đợt 1** · commit `a2fe53a`, `aa156b6`

**Kết quả:** login 1 VU p95 325 → 84 ms; đỉnh 11,3 → 43,0 lần/giây khi tắt bulkhead ([02 §2.1](../02-ket-qua-do.md#21-từng-chức-năng)).

> Notebook: [sa-bankaccount-scaling-benchmark.ipynb](../notebooks/sa-bankaccount-scaling-benchmark.ipynb).
>
> Các bảng dưới là lần đo ban đầu để chọn số vòng, setting riêng (40–80 request mỗi mức, `DB_POOL_MAX=15`, `UV_THREADPOOL_SIZE=16`). Số so sánh chính thức: [02 §2](../02-ket-qua-do.md#2-đợt-1-và-đợt-2).

## Vấn đề

Phase 1: đăng nhập kẹt ở ~11–12 RPS, CPU ~390% (hết 4 lõi).

bcrypt 12 vòng tốn ~302 ms CPU mỗi lần → trần lý thuyết `4 / 0,302 ≈ 13` RPS. Nút thắt là CPU, nên tăng pool hay `UV_THREADPOOL_SIZE` không giúp được.

Mỗi vòng bớt đi → nhanh gấp đôi, nhưng hash bị lộ thì dò mật khẩu cũng nhanh gấp đôi.

## Code thay đổi

Chỉ đổi giá trị mặc định:

| File | Trước | Sau |
| :--- | :--- | :--- |
| `src/common/config/env.schema.ts` | `BCRYPT_ROUNDS: number = 12;` | `= 10;` |
| `src/common/config/app.config.ts` | `?? "12"` | `?? "10"` |
| `.env.example` | `BCRYPT_ROUNDS=12` | `=10` |
| `docker-compose.yml` | `${BCRYPT_ROUNDS:-12}` | `:-10` |
| `test/unit/common/config/env.schema.spec.ts` | kỳ vọng 12 | kỳ vọng 10 |

Hash lưu kèm số vòng (`$2b$12$...`) → tài khoản cũ vẫn đăng nhập được.

## Đo

Mỗi mức: khởi động lại app, đăng ký tài khoản mới (để hash đúng số vòng), đo 1 request đơn, đo concurrency 10/25/50, lặp 3 lần ở 50.

| Vòng | 1 request | RPS ở 50 (3 lần) | RPS trung vị | p95 trung vị | So với 12 | OWASP (≥ 10) |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| 12 (gốc) | 302,4 ms | 11,4 · 11,2 · 11,2 | 11,2 | 4.411 ms | | Đạt |
| 11 | 153,1 ms | 22,2 · 21,8 · 22,3 | 22,2 | 2.269 ms | +98% · −49% | Đạt |
| **10 (chọn)** | **80,3 ms** | 43,2 · 42,9 · 43,2 | **43,2** | **1.165 ms** | **+286% · −74%** | **Đạt** |
| 9 | 44,5 ms | 79,6 · 78,6 · 80,0 | 79,6 | 600 ms | +611% · −86% | Không |
| 8 | 27,2 ms | 138,1 · 138,6 · 141,3 | 138,6 | 297 ms | +1.138% · −93% | Không |

Theo mức tải (RPS / p95 ms):

| Vòng | 10 | 25 | 50 |
| :---: | :---: | :---: | :---: |
| 12 | 11,1 / 1.025 | 10,8 / 2.894 | 11,2 / 4.448 |
| 11 | 21,5 / 639 | 21,8 / 1.402 | 21,8 / 2.360 |
| **10** | **40,9 / 374** | **40,5 / 743** | **42,6 / 1.068** |
| 9 | 72,4 / 209 | 77,6 / 397 | 76,7 / 629 |
| 8 | 111,3 / 140 | 119,1 / 239 | 133,0 / 293 |

![Hình 1](../images/chart_part3_bcrypt_tuning.png)

**Hình 1: Đăng nhập theo số vòng bcrypt (lần đo chọn tham số).** Mỗi vòng bớt đi, thời gian gần như giảm nửa.

## Đọc kết quả

- Mỗi vòng bớt đi: thời gian gần như giảm nửa, RPS gần như gấp đôi (`11,2 → 22,2 → 43,2`).
- RPS gần như không đổi từ concurrency 10 đến 50 → CPU đã chạy hết công suất, không phát sinh lỗi.
- 8 và 9 nhanh hơn nhưng dưới mức tối thiểu OWASP khuyến nghị (10) → loại.

**Chọn 10.** Đánh đổi: hash bị lộ thì dò nhanh hơn 4 lần so với 12.

## Đo lại trên setting Phase 1

Lần đo chọn số vòng ở trên dùng setting riêng. Khi đo lại trên setting Phase 1, cùng bản gốc (Hình 2), kết quả giữ nguyên chiều: một người đăng nhập nhanh hơn gần 4 lần, và khi không giới hạn bằng bulkhead, đăng nhập đạt 43 lần/giây.

![Hình 2](../images/hinh-dot-1-dang-nhap.png)

**Hình 2: Đăng nhập trên setting Phase 1 (lần đo 1).** (a) Request thành công mỗi giây theo số người dùng. (b) p95 khi một người đăng nhập.

## Hệ quả phụ: lộ email đã đăng ký, và cách chặn

Email không tồn tại → login vẫn chạy `bcrypt.compare` với một hash giả, để thời gian trả lời giống email có thật. Hash giả viết cứng 12 vòng. Sau khi hạ xuống 10:

| Trường hợp | `compare` (máy dev) |
| :--- | ---: |
| Email có thật (10 vòng) | ~48 ms |
| Email không tồn tại (hash giả 12 vòng) | ~195 ms |

→ Nhìn thời gian là biết email đã đăng ký hay chưa.

**Sửa** (`aa156b6`): `login.use-case.ts`: tạo hash giả một lần lúc khởi động, bằng chính `PasswordHasher` → luôn cùng số vòng.

```ts
// Trước
const DUMMY_HASH = "$2b$12$CwTycUXWue0Thq9StjUM0uJ8i6ByfLwqOAn9d.Xz3.dK5xj5v5x5e";
...
: await this.passwordHasher.compare(dto.password, DUMMY_HASH);

// Sau
prepareDummyHash(): Promise<string> {
  this.dummyHash ??= Promise.resolve()
    .then(() => this.passwordHasher.hash(randomBytes(32).toString("hex")))
    .catch((error) => { this.dummyHash = undefined; throw error; });
  return this.dummyHash;
}
...
: await this.passwordHasher.compare(dto.password, await this.prepareDummyHash());
```

`identity.module.ts` gọi `await useCase.prepareDummyHash()` khi tạo `LoginUseCase`. Thêm 1 unit test.

**Tiếp theo (đã làm ở đợt 2):** tài khoản đăng ký trước khi đổi vẫn hash 12 vòng → vẫn chậm hơn email không tồn tại. Đã thêm băm lại sau khi đăng nhập đúng ([05](05-chong-do-mat-khau.md#3-băm-lại-hash-bcrypt-cũ)).
