import type Redis from "ioredis";
import { FixedWindowCounter } from "./fixed-window-counter";

export interface WindowCount {
  count: number;
  retryAfterSeconds: number;
}

/**
 * Bộ đếm theo cửa sổ thời gian cố định, dùng cho giới hạn theo IP và khoá đăng nhập.
 * 2 bản: trong bộ nhớ (1 tiến trình) và Redis (dùng chung mọi tiến trình, mọi instance).
 */
export interface WindowCounter {
  increment(key: string): Promise<WindowCount>;
  peek(key: string): Promise<WindowCount>;
  reset(key: string): Promise<void>;
}

export class MemoryWindowCounter implements WindowCounter {
  private readonly counter: FixedWindowCounter;

  constructor(windowMs: number, now: () => number = Date.now) {
    this.counter = new FixedWindowCounter(windowMs, now);
  }

  async increment(key: string): Promise<WindowCount> {
    return this.counter.increment(key);
  }

  async peek(key: string): Promise<WindowCount> {
    return this.counter.peek(key);
  }

  async reset(key: string): Promise<void> {
    this.counter.reset(key);
  }
}

// INCR và đặt hạn trong 1 lệnh nguyên tử: 2 tiến trình cùng tăng không mất lần đếm nào,
// key không bao giờ bị kẹt không có hạn.
const INCREMENT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {count, ttl}`;

/**
 * Bộ đếm trên Redis. Key: `<prefix><key>`, tự hết hạn sau windowMs.
 *
 * Redis lỗi hoặc chậm quá 500 ms → coi như đếm 0 (cho qua) và ghi log.
 * Lý do: giới hạn này chống dò mật khẩu; Redis hỏng không nên chặn mọi người đăng nhập.
 * Bulkhead bcrypt vẫn chặn số phép băm, nên kẻ dò không nhanh hơn được.
 */
export class RedisWindowCounter implements WindowCounter {
  constructor(
    private readonly redis: Redis,
    private readonly prefix: string,
    private readonly windowMs: number,
    private readonly onError: (error: unknown) => void = () => undefined,
  ) {}

  async increment(key: string): Promise<WindowCount> {
    try {
      const [count, ttl] = (await this.redis.eval(
        INCREMENT_SCRIPT, 1, this.prefix + key, this.windowMs,
      )) as [number, number];
      return { count, retryAfterSeconds: ttl / 1000 };
    } catch (error) {
      this.onError(error);
      return { count: 0, retryAfterSeconds: 0 };
    }
  }

  async peek(key: string): Promise<WindowCount> {
    try {
      const result = await this.redis.multi().get(this.prefix + key).pttl(this.prefix + key).exec();
      const count = Number(result?.[0]?.[1] ?? 0);
      const ttl = Number(result?.[1]?.[1] ?? -2);
      if (!count || ttl <= 0) return { count: 0, retryAfterSeconds: 0 };
      return { count, retryAfterSeconds: ttl / 1000 };
    } catch (error) {
      this.onError(error);
      return { count: 0, retryAfterSeconds: 0 };
    }
  }

  async reset(key: string): Promise<void> {
    try {
      await this.redis.del(this.prefix + key);
    } catch (error) {
      this.onError(error);
    }
  }
}
