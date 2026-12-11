import { Inject, Injectable } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import securityConfig from "@src/common/config/security.config";
import { FixedWindowCounter } from "@src/common/security/rate-limit";
import { LoginAttemptsPort } from "../../application/ports/login-attempts.port";
import { TooManyLoginAttemptsError } from "../../domain/errors/identity.errors";

/** Đếm lần đăng nhập sai theo email, trong bộ nhớ (mỗi instance đếm riêng). */
@Injectable()
export class InMemoryLoginAttempts implements LoginAttemptsPort {
  private readonly failures: FixedWindowCounter;

  constructor(
    @Inject(securityConfig.KEY)
    private readonly config: Pick<ConfigType<typeof securityConfig>, "loginMaxFailures" | "loginLockSeconds">,
    now: () => number = Date.now,
  ) {
    this.failures = new FixedWindowCounter(config.loginLockSeconds * 1000, now);
  }

  assertNotLocked(email: string): void {
    if (this.config.loginMaxFailures === 0) return;
    const { count, retryAfterSeconds } = this.failures.peek(email);
    if (count >= this.config.loginMaxFailures) {
      throw new TooManyLoginAttemptsError(retryAfterSeconds);
    }
  }

  recordFailure(email: string): void {
    if (this.config.loginMaxFailures === 0) return;
    this.failures.increment(email);
  }

  reset(email: string): void {
    this.failures.reset(email);
  }
}
