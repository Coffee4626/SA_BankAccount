import { CanActivate, ExecutionContext, Inject, Injectable } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import { Request } from "express";
import securityConfig from "@src/common/config/security.config";
import { RateLimitedError } from "@src/common/domain/errors";
import { WindowCounter } from "@src/common/security/rate-limit";

/** Bộ đếm request /auth/* theo IP, cửa sổ 60 giây (bộ nhớ hoặc Redis, xem IdentityModule). */
export const AUTH_RATE_COUNTER = Symbol("AUTH_RATE_COUNTER");

/**
 * Giới hạn số request /auth/* mỗi IP trong 60 giây (AUTH_RATE_LIMIT_PER_MINUTE).
 * Chạy TRƯỚC use case, nên request bị chặn không tốn bcrypt.
 * Nhiều tiến trình đếm chung qua Redis: giới hạn thực đúng bằng cấu hình, không nhân N.
 * IP lấy từ request.ip: đứng sau proxy thì phải bật "trust proxy" cho đúng IP thật.
 */
@Injectable()
export class AuthRateLimitGuard implements CanActivate {
  constructor(
    @Inject(securityConfig.KEY)
    private readonly config: Pick<ConfigType<typeof securityConfig>, "authRateLimitPerMinute">,
    @Inject(AUTH_RATE_COUNTER)
    private readonly counter: WindowCounter,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const limit = this.config.authRateLimitPerMinute;
    if (limit === 0) return true;
    const request = context.switchToHttp().getRequest<Request>();
    const ip = request.ip ?? request.socket?.remoteAddress ?? "unknown";
    const { count, retryAfterSeconds } = await this.counter.increment(ip);
    if (count > limit) throw new RateLimitedError(retryAfterSeconds);
    return true;
  }
}
