import { ExecutionContext } from '@nestjs/common';
import { AuthRateLimitGuard } from '@src/modules/identity/presentation/http/auth-rate-limit.guard';
import { RateLimitedError } from '@src/common/domain/errors/common.errors';
import { MemoryWindowCounter } from '@src/common/security/rate-limit';

const contextFor = (ip: string) => ({
  switchToHttp: () => ({ getRequest: () => ({ ip }) }),
}) as unknown as ExecutionContext;

describe('AuthRateLimitGuard', () => {
  it('cho qua tới giới hạn rồi trả 429 kèm số giây chờ, đếm riêng từng IP', async () => {
    const guard = new AuthRateLimitGuard({ authRateLimitPerMinute: 2 }, new MemoryWindowCounter(60_000));
    await expect(guard.canActivate(contextFor('1.1.1.1'))).resolves.toBe(true);
    await expect(guard.canActivate(contextFor('1.1.1.1'))).resolves.toBe(true);
    const error = await guard.canActivate(contextFor('1.1.1.1')).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RateLimitedError);
    expect((error as RateLimitedError).httpStatus).toBe(429);
    expect((error as RateLimitedError).retryAfterSeconds).toBeGreaterThan(0);
    await expect(guard.canActivate(contextFor('2.2.2.2'))).resolves.toBe(true);
  });

  it('0 = tắt, không đụng tới bộ đếm', async () => {
    const counter = { increment: jest.fn(), peek: jest.fn(), reset: jest.fn() };
    const guard = new AuthRateLimitGuard({ authRateLimitPerMinute: 0 }, counter);
    for (let i = 0; i < 100; i++) await expect(guard.canActivate(contextFor('1.1.1.1'))).resolves.toBe(true);
    expect(counter.increment).not.toHaveBeenCalled();
  });

  it('bộ đếm trả 0 (Redis lỗi, cho qua) → request đi tiếp', async () => {
    const counter = { increment: jest.fn(async () => ({ count: 0, retryAfterSeconds: 0 })), peek: jest.fn(), reset: jest.fn() };
    const guard = new AuthRateLimitGuard({ authRateLimitPerMinute: 1 }, counter);
    await expect(guard.canActivate(contextFor('1.1.1.1'))).resolves.toBe(true);
  });
});
