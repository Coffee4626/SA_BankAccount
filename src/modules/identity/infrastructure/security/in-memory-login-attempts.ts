import { createHash } from "node:crypto";
import { ConfigType } from "@nestjs/config";
import securityConfig from "@src/common/config/security.config";
import { MemoryWindowCounter, WindowCounter } from "@src/common/security/rate-limit";
import { LoginAttemptsPort } from "../../application/ports/login-attempts.port";
import { TooManyLoginAttemptsError } from "../../domain/errors/identity.errors";

type LockConfig = Pick<ConfigType<typeof securityConfig>, "loginMaxFailures" | "loginLockSeconds">;

/**
 * Đếm lần đăng nhập sai theo email trên một WindowCounter.
 * Counter là Redis khi chạy nhiều tiến trình, để khoá có hiệu lực ở mọi tiến trình.
 * Key là SHA-256 của email: Redis không giữ email dạng rõ.
 */
export class CounterLoginAttempts implements LoginAttemptsPort {
  constructor(
    private readonly config: LockConfig,
    private readonly failures: WindowCounter,
  ) {}

  async assertNotLocked(email: string): Promise<void> {
    if (this.config.loginMaxFailures === 0) return;
    const { count, retryAfterSeconds } = await this.failures.peek(keyOf(email));
    if (count >= this.config.loginMaxFailures) {
      throw new TooManyLoginAttemptsError(retryAfterSeconds);
    }
  }

  async recordFailure(email: string): Promise<void> {
    if (this.config.loginMaxFailures === 0) return;
    await this.failures.increment(keyOf(email));
  }

  async reset(email: string): Promise<void> {
    await this.failures.reset(keyOf(email));
  }
}

/** Bản trong bộ nhớ (1 tiến trình). Tham số `now` chỉ để test điều khiển thời gian. */
export class InMemoryLoginAttempts extends CounterLoginAttempts {
  constructor(config: LockConfig, now: () => number = Date.now) {
    super(config, new MemoryWindowCounter(config.loginLockSeconds * 1000, now));
  }
}

function keyOf(email: string): string {
  return createHash("sha256").update(email).digest("hex");
}
