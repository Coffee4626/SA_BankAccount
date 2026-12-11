import { CanActivate, ExecutionContext, Inject, Injectable } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import { Request } from "express";
import securityConfig from "@src/common/config/security.config";
import { RateLimitedError } from "@src/common/domain/errors";
import { FixedWindowCounter } from "@src/common/security/rate-limit";

/**
 * Giới hạn số request /auth/* mỗi IP trong 60 giây (AUTH_RATE_LIMIT_PER_MINUTE).
 * Chạy TRƯỚC use case, nên request bị chặn không tốn bcrypt.
 * IP lấy từ request.ip: đứng sau proxy thì phải bật "trust proxy" cho đúng IP thật.
 */
@Injectable()
export class AuthRateLimitGuard implements CanActivate {
  private readonly counter = new FixedWindowCounter(60_000);

  constructor(
    @Inject(securityConfig.KEY)
    private readonly config: Pick<ConfigType<typeof securityConfig>, "authRateLimitPerMinute">,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const limit = this.config.authRateLimitPerMinute;
    if (limit === 0) return true;
    const request = context.switchToHttp().getRequest<Request>();
    const ip = request.ip ?? request.socket?.remoteAddress ?? "unknown";
    const { count, retryAfterSeconds } = this.counter.increment(ip);
    if (count > limit) throw new RateLimitedError(retryAfterSeconds);
    return true;
  }
}
