import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { describe, beforeAll, afterAll, it, expect } from '@jest/globals';
import { config as loadEnv } from 'dotenv';
import { MemoryWindowCounter, RedisWindowCounter } from '@src/common/security/rate-limit';
import { CounterLoginAttempts } from '@src/modules/identity/infrastructure/security/in-memory-login-attempts';
import { InMemoryRevokedSessions } from '@src/modules/identity/infrastructure/security/in-memory-revoked-sessions';
import { BroadcastRevokedSessions } from '@src/modules/identity/infrastructure/security/broadcast-revoked-sessions';
import { TooManyLoginAttemptsError } from '@src/modules/identity/domain/errors/identity.errors';

loadEnv({ quiet: true });

/**
 * Mỗi "tiến trình" ở đây là 1 client Redis riêng, giống các tiến trình API trong cluster.
 * Cần Redis thật: TEST_REDIS_URL (vd. redis://127.0.0.1:56379, docker run -p 56379:6379 redis).
 */
describe('Trạng thái dùng chung qua Redis (Redis thật)', () => {
  const url = process.env.TEST_REDIS_URL;
  const run = randomUUID();
  let a: Redis;
  let b: Redis;

  beforeAll(async () => {
    if (!url) throw new Error('TEST_REDIS_URL is required for Redis integration tests');
    a = new Redis(url);
    b = new Redis(url);
    await Promise.all([a.ping(), b.ping()]);
  });

  afterAll(async () => {
    const keys = await a.keys(`test:${run}:*`);
    if (keys.length) await a.del(...keys);
    await Promise.all([a.quit(), b.quit()]);
  });

  it('2 tiến trình cùng tăng 100 lần song song: đếm đủ 1..100, không trùng, có hạn', async () => {
    const prefix = `test:${run}:rl:`;
    const counters = [new RedisWindowCounter(a, prefix, 60_000), new RedisWindowCounter(b, prefix, 60_000)];
    const results = await Promise.all(
      Array.from({ length: 100 }, (_, i) => counters[i % 2].increment('1.2.3.4')),
    );
    expect(results.map(r => r.count).sort((x, y) => x - y)).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
    const ttl = await a.pttl(`${prefix}1.2.3.4`);
    expect(ttl).toBeGreaterThan(55_000);
    expect(ttl).toBeLessThanOrEqual(60_000);
    expect((await counters[1].peek('1.2.3.4')).count).toBe(100);
    await counters[0].reset('1.2.3.4');
    expect((await counters[1].peek('1.2.3.4')).count).toBe(0);
  });

  it('hết cửa sổ thì đếm lại từ 1', async () => {
    const counter = new RedisWindowCounter(a, `test:${run}:short:`, 150);
    await counter.increment('k');
    expect((await counter.increment('k')).count).toBe(2);
    await new Promise(r => setTimeout(r, 250));
    expect((await counter.increment('k')).count).toBe(1);
  });

  it('sai mật khẩu ở tiến trình A, bị khoá ở tiến trình B', async () => {
    const config = { loginMaxFailures: 3, loginLockSeconds: 60 };
    const prefix = `test:${run}:login:`;
    const onA = new CounterLoginAttempts(config, new RedisWindowCounter(a, prefix, 60_000));
    const onB = new CounterLoginAttempts(config, new RedisWindowCounter(b, prefix, 60_000));
    await onA.recordFailure('x@example.test');
    await onB.recordFailure('x@example.test');
    await expect(onB.assertNotLocked('x@example.test')).resolves.toBeUndefined();
    await onA.recordFailure('x@example.test');
    const error = await onB.assertNotLocked('x@example.test').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TooManyLoginAttemptsError);
    expect((error as TooManyLoginAttemptsError).retryAfterSeconds).toBeGreaterThan(50);
    // key là SHA-256, Redis không giữ email dạng rõ
    expect((await a.keys(`${prefix}*`)).some(k => k.includes('example'))).toBe(false);
    // bản trong bộ nhớ: mỗi tiến trình đếm riêng, B không bị khoá (lý do phải dùng Redis)
    const memA = new CounterLoginAttempts(config, new MemoryWindowCounter(60_000));
    const memB = new CounterLoginAttempts(config, new MemoryWindowCounter(60_000));
    for (let i = 0; i < 3; i++) await memA.recordFailure('y@example.test');
    await expect(memB.assertNotLocked('y@example.test')).resolves.toBeUndefined();
  });

  it('Redis không tới được: cho qua (đếm 0) và báo lỗi qua onError, không treo', async () => {
    const dead = new Redis('redis://127.0.0.1:1', { maxRetriesPerRequest: 0, enableOfflineQueue: false, lazyConnect: true });
    dead.on('error', () => undefined);
    const errors: unknown[] = [];
    const counter = new RedisWindowCounter(dead, `test:${run}:dead:`, 60_000, e => errors.push(e));
    const started = Date.now();
    await expect(counter.increment('k')).resolves.toEqual({ count: 0, retryAfterSeconds: 0 });
    await expect(counter.peek('k')).resolves.toEqual({ count: 0, retryAfterSeconds: 0 });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(errors.length).toBe(2);
    dead.disconnect();
  });

  it('đăng xuất ở tiến trình A: token bị chặn ở tiến trình B, không cần hỏi Redis mỗi request', async () => {
    const onA = await BroadcastRevokedSessions.create(new InMemoryRevokedSessions(60_000), a);
    const localB = new InMemoryRevokedSessions(60_000);
    const onB = await BroadcastRevokedSessions.create(localB, b);
    const sid = randomUUID();
    expect(onB.has(sid)).toBe(false);
    onA.add(sid);
    for (let i = 0; i < 50 && !onB.has(sid); i++) await new Promise(r => setTimeout(r, 10));
    expect(onB.has(sid)).toBe(true);
    expect(localB.has(sid)).toBe(true); // B tra Map của chính nó
    await Promise.all([onA.onModuleDestroy(), onB.onModuleDestroy()]);
  });
});
