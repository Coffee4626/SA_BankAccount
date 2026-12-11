import { ExecutionContext } from '@nestjs/common';
import { AuthRateLimitGuard } from '@src/modules/identity/presentation/http/auth-rate-limit.guard';
import { RateLimitedError } from '@src/common/domain/errors/common.errors';

const contextFor = (ip: string) => ({
  switchToHttp: () => ({ getRequest: () => ({ ip }) }),
}) as unknown as ExecutionContext;

describe('AuthRateLimitGuard', () => {
  it('cho qua tới giới hạn rồi trả 429 kèm số giây chờ, đếm riêng từng IP', () => {
    const guard = new AuthRateLimitGuard({ authRateLimitPerMinute: 2 });
    expect(guard.canActivate(contextFor('1.1.1.1'))).toBe(true);
    expect(guard.canActivate(contextFor('1.1.1.1'))).toBe(true);
    let error: unknown;
    try { guard.canActivate(contextFor('1.1.1.1')); } catch (e) { error = e; }
    expect(error).toBeInstanceOf(RateLimitedError);
    expect((error as RateLimitedError).httpStatus).toBe(429);
    expect((error as RateLimitedError).retryAfterSeconds).toBeGreaterThan(0);
    expect(guard.canActivate(contextFor('2.2.2.2'))).toBe(true);
  });

  it('0 = tắt', () => {
    const guard = new AuthRateLimitGuard({ authRateLimitPerMinute: 0 });
    for (let i = 0; i < 1000; i++) expect(guard.canActivate(contextFor('1.1.1.1'))).toBe(true);
  });
});
