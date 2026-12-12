import { describe, it, expect } from '@jest/globals';
import { readRequestMeta } from '@src/common/http/decorators';

describe('readRequestMeta', () => {
  it('lấy IP, User-Agent và requestId từ request', () => {
    const meta = readRequestMeta({
      ip: '203.0.113.5',
      headers: { 'user-agent': 'curl/8.0' },
      requestId: 'req-42',
    } as never);
    expect(meta).toEqual({ ip: '203.0.113.5', userAgent: 'curl/8.0', requestId: 'req-42' });
  });

  it('cắt User-Agent còn 256 ký tự, thiếu thông tin thì trả null', () => {
    const meta = readRequestMeta({ headers: { 'user-agent': 'x'.repeat(1000) } } as never);
    expect(meta.userAgent).toHaveLength(256);
    expect(meta.ip).toBeNull();
    expect(meta.requestId).toBeNull();
  });
});
