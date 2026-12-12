import { describe, beforeEach, it, expect, jest } from '@jest/globals';
import { SessionIssuer, hashRefreshToken } from '@src/modules/identity/application/use-cases/session-issuer';
import { RefreshSessionUseCase } from '@src/modules/identity/application/use-cases/refresh-session.use-case';
import { LogoutUseCase } from '@src/modules/identity/application/use-cases/logout.use-case';
import { RotateResult, SessionRepositoryPort } from '@src/modules/identity/application/ports/session.repository.port';
import { TokenServicePort } from '@src/common/security/ports/token-service.port';
import { InvalidRefreshTokenError } from '@src/modules/identity/domain/errors';
import { InMemoryRevokedSessions } from '@src/modules/identity/infrastructure/security/in-memory-revoked-sessions';

/** Kho phiên trong bộ nhớ, cùng luật với bản Prisma: token dùng 1 lần, phiên thu hồi thì token chết. */
class FakeSessions implements SessionRepositoryPort {
  sessions = new Map<string, { userId: string; revokedAt?: Date; reason?: string }>();
  tokens = new Map<string, { sessionId: string; expiresAt: Date; usedAt?: Date }>();
  private seq = 0;

  async create(input: { userId: string; tokenHash: string; expiresAt: Date }) {
    const id = `sess-${++this.seq}`;
    this.sessions.set(id, { userId: input.userId });
    this.tokens.set(input.tokenHash, { sessionId: id, expiresAt: input.expiresAt });
    return id;
  }
  async rotate(oldHash: string, newHash: string, newExpiresAt: Date): Promise<RotateResult> {
    const token = this.tokens.get(oldHash);
    if (!token) return { status: 'INVALID' };
    if (token.usedAt) return { status: 'REUSED', sessionId: token.sessionId };
    const session = this.sessions.get(token.sessionId)!;
    if (session.revokedAt || token.expiresAt.getTime() <= Date.now()) return { status: 'INVALID' };
    token.usedAt = new Date();
    this.tokens.set(newHash, { sessionId: token.sessionId, expiresAt: newExpiresAt });
    return { status: 'ROTATED', sessionId: token.sessionId, userId: session.userId };
  }
  async revoke(sessionId: string, userId: string, reason: 'LOGOUT' | 'LOGOUT_ALL' | 'REUSE_DETECTED') {
    const s = this.sessions.get(sessionId);
    if (!s || s.userId !== userId || s.revokedAt) return false;
    Object.assign(s, { revokedAt: new Date(), reason });
    return true;
  }
  async revokeById(sessionId: string, reason: 'LOGOUT' | 'LOGOUT_ALL' | 'REUSE_DETECTED') {
    const s = this.sessions.get(sessionId);
    if (s && !s.revokedAt) Object.assign(s, { revokedAt: new Date(), reason });
  }
  async revokeAllForUser(userId: string, reason: 'LOGOUT' | 'LOGOUT_ALL' | 'REUSE_DETECTED') {
    const ids: string[] = [];
    for (const [id, s] of this.sessions) {
      if (s.userId === userId && !s.revokedAt) { Object.assign(s, { revokedAt: new Date(), reason }); ids.push(id); }
    }
    return ids;
  }
  async findRevokedSince() { return []; }
}

describe('Phiên đăng nhập: cấp, đổi refresh token, đăng xuất', () => {
  let sessions: FakeSessions;
  let tokens: TokenServicePort;
  let revoked: InMemoryRevokedSessions;
  let issuer: SessionIssuer;
  let refresh: RefreshSessionUseCase;
  let logout: LogoutUseCase;

  beforeEach(() => {
    sessions = new FakeSessions();
    tokens = {
      signAccessToken: jest.fn(async (userId: string, sid?: string) => `access:${userId}:${sid}`),
      verifyAccessToken: jest.fn(async () => ({ sub: 'x' })),
    };
    revoked = new InMemoryRevokedSessions(15 * 60_000);
    issuer = new SessionIssuer(sessions, tokens, 7, () => Date.parse('2026-12-12T00:00:00Z'));
    refresh = new RefreshSessionUseCase(issuer, sessions, revoked);
    logout = new LogoutUseCase(sessions, revoked);
  });

  it('đăng nhập: access token mang sid, refresh token ngẫu nhiên, DB chỉ lưu hash, hạn 7 ngày', async () => {
    const pair = await issuer.start('U1');
    expect(pair.accessToken).toBe('access:U1:sess-1');
    expect(pair.refreshToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(sessions.tokens.has(pair.refreshToken)).toBe(false);
    expect(sessions.tokens.has(hashRefreshToken(pair.refreshToken))).toBe(true);
    expect(pair.refreshTokenExpiresAt.toISOString()).toBe('2026-12-19T00:00:00.000Z');
  });

  it('refresh: trả cặp token mới cùng phiên, token cũ không dùng lại được', async () => {
    const first = await issuer.start('U1');
    const second = await refresh.execute({ refreshToken: first.refreshToken });
    expect(second.refreshToken).not.toBe(first.refreshToken);
    expect(second.accessToken).toBe('access:U1:sess-1');
    await expect(refresh.execute({ refreshToken: second.refreshToken })).resolves.toBeDefined();
  });

  it('gửi lại refresh token đã dùng: thu hồi cả phiên, chặn access token của phiên ngay', async () => {
    const first = await issuer.start('U1');
    const second = await refresh.execute({ refreshToken: first.refreshToken });

    await expect(refresh.execute({ refreshToken: first.refreshToken })).rejects.toThrow(InvalidRefreshTokenError);
    expect(sessions.sessions.get('sess-1')).toMatchObject({ reason: 'REUSE_DETECTED' });
    expect(revoked.has('sess-1')).toBe(true);
    // Token mới nhất (có thể đang nằm trong tay kẻ gian) cũng chết theo phiên.
    await expect(refresh.execute({ refreshToken: second.refreshToken })).rejects.toThrow(InvalidRefreshTokenError);
  });

  it('token không tồn tại: 401 INVALID_REFRESH_TOKEN, không thu hồi gì', async () => {
    await issuer.start('U1');
    await expect(refresh.execute({ refreshToken: 'made-up' })).rejects.toMatchObject({ errorCode: 'INVALID_REFRESH_TOKEN', httpStatus: 401 });
    expect(revoked.size).toBe(0);
  });

  it('đăng xuất: thu hồi đúng phiên hiện tại, phiên khác của user vẫn dùng được', async () => {
    const laptop = await issuer.start('U1');
    const phone = await issuer.start('U1');

    await expect(logout.execute({ userId: 'U1', sessionId: 'sess-1' })).resolves.toEqual({ revokedSessions: 1 });
    expect(revoked.has('sess-1')).toBe(true);
    expect(revoked.has('sess-2')).toBe(false);
    await expect(refresh.execute({ refreshToken: laptop.refreshToken })).rejects.toThrow(InvalidRefreshTokenError);
    await expect(refresh.execute({ refreshToken: phone.refreshToken })).resolves.toBeDefined();
  });

  it('đăng xuất mọi thiết bị: thu hồi mọi phiên của user, không đụng user khác', async () => {
    await issuer.start('U1');
    await issuer.start('U1');
    const other = await issuer.start('U2');

    await expect(logout.execute({ userId: 'U1', sessionId: 'sess-1', allSessions: true })).resolves.toEqual({ revokedSessions: 2 });
    expect(revoked.has('sess-1') && revoked.has('sess-2')).toBe(true);
    await expect(refresh.execute({ refreshToken: other.refreshToken })).resolves.toBeDefined();
  });

  it('không cho thu hồi phiên của user khác', async () => {
    await issuer.start('U2');
    await expect(sessions.revoke('sess-1', 'U1', 'LOGOUT')).resolves.toBe(false);
  });
});

describe('InMemoryRevokedSessions', () => {
  it('nhớ phiên đến hết JWT_ACCESS_TTL rồi tự quên', () => {
    let now = 0;
    const revoked = new InMemoryRevokedSessions(60_000, () => now);
    revoked.add('s1');
    now = 59_999;
    expect(revoked.has('s1')).toBe(true);
    now = 60_000;
    expect(revoked.has('s1')).toBe(false);
    expect(revoked.size).toBe(0);
  });

  it('dọn mục hết hạn khi sweep', () => {
    let now = 0;
    const revoked = new InMemoryRevokedSessions(1_000, () => now);
    revoked.add('a');
    revoked.add('b');
    now = 5_000;
    revoked.sweep();
    expect(revoked.size).toBe(0);
  });
});
