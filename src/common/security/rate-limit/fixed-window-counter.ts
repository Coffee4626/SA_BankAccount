/**
 * Đếm số lần theo key trong một cửa sổ thời gian cố định, lưu trong bộ nhớ tiến trình.
 *
 * - Lần đếm đầu tiên của key mở một cửa sổ dài `windowMs`.
 * - Hết cửa sổ thì key được đếm lại từ 0.
 * - Chạy nhiều instance API thì mỗi instance đếm riêng (giới hạn thực = N × limit).
 *   Muốn dùng chung giữa các instance cần chuyển sang Redis.
 */
export class FixedWindowCounter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();
  private lastSweep = 0;

  constructor(
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Tăng bộ đếm, trả về số lần đã đếm trong cửa sổ hiện tại và số giây còn lại. */
  increment(key: string): { count: number; retryAfterSeconds: number } {
    const now = this.now();
    this.sweep(now);
    let window = this.windows.get(key);
    if (!window || window.resetAt <= now) {
      window = { count: 0, resetAt: now + this.windowMs };
      this.windows.set(key, window);
    }
    window.count++;
    return { count: window.count, retryAfterSeconds: (window.resetAt - now) / 1000 };
  }

  /** Đọc số lần hiện tại mà không tăng. */
  peek(key: string): { count: number; retryAfterSeconds: number } {
    const now = this.now();
    const window = this.windows.get(key);
    if (!window || window.resetAt <= now) return { count: 0, retryAfterSeconds: 0 };
    return { count: window.count, retryAfterSeconds: (window.resetAt - now) / 1000 };
  }

  reset(key: string): void {
    this.windows.delete(key);
  }

  get size(): number {
    return this.windows.size;
  }

  // Xoá cửa sổ đã hết hạn, tối đa mỗi windowMs một lần, để Map không phình mãi.
  private sweep(now: number): void {
    if (now - this.lastSweep < this.windowMs) return;
    this.lastSweep = now;
    for (const [key, window] of this.windows) {
      if (window.resetAt <= now) this.windows.delete(key);
    }
  }
}
