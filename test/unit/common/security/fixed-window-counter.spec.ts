import { FixedWindowCounter } from '@src/common/security/rate-limit';

describe('FixedWindowCounter', () => {
  it('đếm trong cửa sổ, đếm lại khi hết cửa sổ, và trả số giây còn lại', () => {
    let now = 0;
    const counter = new FixedWindowCounter(60_000, () => now);
    expect(counter.increment('ip').count).toBe(1);
    now = 15_000;
    expect(counter.increment('ip')).toEqual({ count: 2, retryAfterSeconds: 45 });
    expect(counter.increment('other').count).toBe(1);
    now = 60_000;
    expect(counter.increment('ip').count).toBe(1);
  });

  it('peek không tăng bộ đếm; reset xoá key', () => {
    const counter = new FixedWindowCounter(1000, () => 0);
    counter.increment('k');
    expect(counter.peek('k').count).toBe(1);
    expect(counter.peek('k').count).toBe(1);
    counter.reset('k');
    expect(counter.peek('k').count).toBe(0);
  });

  it('dọn cửa sổ hết hạn để bộ nhớ không phình', () => {
    let now = 0;
    const counter = new FixedWindowCounter(1000, () => now);
    for (let i = 0; i < 100; i++) counter.increment(`ip-${i}`);
    expect(counter.size).toBe(100);
    now = 5000;
    counter.increment('new');
    expect(counter.size).toBe(1);
  });
});
