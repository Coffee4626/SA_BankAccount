import { describe, it, expect } from '@jest/globals';
import { parseDurationSeconds } from '@src/common/config/duration';

describe('parseDurationSeconds', () => {
  it.each([
    ['900', 900], ['30s', 30], ['15m', 900], ['2h', 7200], ['7d', 604800],
  ])('%s → %i giây', (value, seconds) => {
    expect(parseDurationSeconds(value)).toBe(seconds);
  });

  it.each(['', '15 m', '1w', '-5m', '2 days'])('từ chối "%s"', (value) => {
    expect(() => parseDurationSeconds(value)).toThrow();
  });
});
