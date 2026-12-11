# Giới hạn số phép băm mật khẩu chạy cùng lúc (bulkhead cho đăng nhập)

**Người làm:** Coffee4626 — PR #5, nhánh `perf/bulkhead`.

## 1. Vấn đề

Đăng nhập và đăng ký phải chạy bcrypt, mỗi lần tốn vài chục đến vài trăm ms CPU. Khi nhiều người đăng nhập cùng lúc, bcrypt chiếm gần hết 4 CPU, nên các request khác (xem tài khoản, chuyển tiền) cũng bị chậm theo dù chúng không liên quan đến mật khẩu.

Ý tưởng: chỉ cho **tối đa N phép bcrypt** chạy cùng lúc. Request đăng nhập thứ N+1 phải chờ trong hàng đợi (nếu có bật), hoặc bị trả `503` ngay. Phần CPU còn lại dành cho các chức năng khác. Tên gọi "bulkhead" lấy từ vách ngăn trong tàu thuỷ: một khoang bị ngập không kéo cả tàu chìm.

## 2. Code đã thay đổi

**a) Hàng đợi và giới hạn nằm trong `BcryptPasswordHasher`** — `src/modules/identity/infrastructure/security/bcrypt-password-hasher.ts`. Cả `hash` (đăng ký) và `compare` (đăng nhập) đều đi qua hàm `run`:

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
  if (limit === 0) return operation();          // 0 = tắt bulkhead
  if (this.activeOperations < limit) {
    this.activeOperations++;                     // còn chỗ: chạy luôn
  } else {
    await this.waitForSlot();                    // hết chỗ: vào hàng đợi hoặc bị từ chối
  }
  try {
    return await operation();
  } finally {
    this.releaseSlot();                          // nhường chỗ cho người đầu hàng đợi
  }
}
```

`waitForSlot` từ chối ngay nếu hàng đợi đầy (`BCRYPT_MAX_QUEUE`), hoặc từ chối sau `BCRYPT_QUEUE_TIMEOUT_MS` nếu chờ quá lâu. `releaseSlot` trao chỗ trống cho người chờ lâu nhất trước, để request mới đến không chen ngang.

**b) Lỗi mới** — `src/modules/identity/domain/errors/identity.errors.ts`:

```ts
export class AuthCapacityExceededError extends AppError {
  readonly errorCode = "AUTH_CAPACITY_EXCEEDED";
  readonly httpStatus = 503;
}
```

**c) 3 biến cấu hình mới** — `src/common/config/env.schema.ts`, `app.config.ts`, `.env.example`, `docker-compose.yml`:

| Biến | Mặc định | Ý nghĩa |
| :--- | :---: | :--- |
| `BCRYPT_MAX_CONCURRENT` | 2 | Số phép bcrypt chạy cùng lúc trong một tiến trình API. `0` = tắt |
| `BCRYPT_MAX_QUEUE` | 0 | Số request được xếp hàng chờ. `0` = không xếp hàng, hết chỗ là trả 503 |
| `BCRYPT_QUEUE_TIMEOUT_MS` | 500 | Chờ quá thời gian này thì trả 503 |

**d) Test:** 3 unit test mới trong `test/unit/modules/identity/infrastructure/security/bcrypt-password-hasher.spec.ts` (giới hạn dùng chung cho hash và compare; trao chỗ theo thứ tự hàng đợi; request quá hạn bị loại). Kịch bản đo toàn hệ thống `test/performance/kaggle-all-services.js` cũng là của PR này, và được dùng làm phần B trong [bộ đo chung](../01-cach-do.md).

**Sửa thêm khi gộp nhánh** (commit `cb84274`): 2 file integration test (`identity.spec.ts`, `banking-flow.spec.ts`) tạo hasher với cấu hình cũ `{ bcryptRounds: 4 }`, thiếu 3 biến mới, nên mọi phép băm bị chờ với thời gian chờ `undefined` và trả 503. Đã truyền đủ cấu hình, tắt bulkhead trong test.

## 3. Kết quả đo của người làm

> Đo trên commit của PR #5, khi đó `BCRYPT_ROUNDS` vẫn là 12 (chưa gộp PR #3). Sau khi gộp, bcrypt nhanh hơn khoảng 4 lần nên mức giới hạn tối ưu có thể khác. Số đo lại sau khi gộp nằm ở [02-ket-qua-do.md](../02-ket-qua-do.md).

Phép đo chạy song song qua cả 9 endpoint nghiệp vụ trên Kaggle **4 vCPU**, với **72 VU từ 16 IP nguồn**. Mỗi cấu hình có 3 lượt, mỗi lượt làm nóng 10 giây và đo 60 giây. Tất cả cấu hình đều tắt rate limit. [Notebook Kaggle](https://www.kaggle.com/code/binhanyb/bank-bcrypt-queue-matrix-261208-011913)

Để chạy lại, mở [notebook Pha 2 trong repo](../notebooks/phase2-bulkhead-load-test.ipynb) trên Kaggle và đặt `COMMIT` thành SHA đã push chứa bulkhead, queue và kịch bản k6.

### 1. Baseline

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

### 2. Bulkhead và queue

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

### 3. Kết luận của người làm

**Bulkhead 2 + queue** cho kết quả tốt nhất nếu ưu tiên giao dịch. So với baseline, throughput thành công toàn hệ thống tăng **63%** và p95 chuyển tiền giảm **64%**, từ 1.509,49 xuống 544,55 ms.

Nếu ưu tiên đăng nhập và đăng ký, **bulkhead 5 không queue** giữ khoảng **96% throughput Identity** của baseline. Ở cùng mức bulkhead, thêm queue làm p95 login tăng và throughput Identity chỉ thay đổi nhẹ.

## 4. Đánh đổi và việc còn lại

- **Đăng nhập bị từ chối nhiều hơn.** Với mặc định `2` và không có hàng đợi, chỉ cần 3 người đăng nhập cùng lúc là người thứ 3 nhận `503`. Chạy thử trên máy dev: 5 VU đăng nhập liên tục thì ~40% request bị `503`. Đây là chủ ý (ưu tiên giao dịch), nhưng cần chọn lại mặc định dựa trên số đo sau khi gộp (xem [02-ket-qua-do.md](../02-ket-qua-do.md)).
- **Báo cáo khuyến nghị "bulkhead 2 + hàng đợi"** nhưng code để mặc định `BCRYPT_MAX_QUEUE=0`. Cần thống nhất.
- **Response `503` chưa có header `Retry-After`** để client biết bao lâu thì thử lại.
- **Giới hạn tính theo từng tiến trình.** Chạy 3 instance API thì tổng giới hạn là 3 × N.
