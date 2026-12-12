// Dùng jsonwebtoken thật (không mock) để kiểm tra việc cố định thuật toán.
import * as jwt from 'jsonwebtoken';
import { JwtTokenService } from '@src/modules/identity/infrastructure/security/jwt-token.service';
import { UnauthorizedError } from '@src/common/domain/errors/common.errors';
import { InMemoryRevokedSessions } from '@src/modules/identity/infrastructure/security/in-memory-revoked-sessions';

describe('JwtTokenService - chỉ chấp nhận HS256', () => {
  const secret = 'super-secret-key-for-jwt-testing';
  const revoked = new InMemoryRevokedSessions(5 * 60_000);
  const service = new JwtTokenService({ accessSecret: secret, accessTtl: '5m' }, revoked);

  it('chấp nhận token HS256 do chính service ký', async () => {
    const token = await service.signAccessToken('user-1');
    await expect(service.verifyAccessToken(token)).resolves.toEqual({ sub: 'user-1' });
  });

  it('từ chối token cùng secret nhưng ký bằng thuật toán khác (HS512)', async () => {
    const token = jwt.sign({ sub: 'user-1' }, secret, { algorithm: 'HS512' });
    await expect(service.verifyAccessToken(token)).rejects.toThrow(UnauthorizedError);
  });

  it('từ chối token không chữ ký (alg none)', async () => {
    const token = jwt.sign({ sub: 'user-1' }, '', { algorithm: 'none' } as any);
    await expect(service.verifyAccessToken(token)).rejects.toThrow(UnauthorizedError);
  });

  it('token có sid: trả sid; phiên bị thu hồi thì từ chối ngay dù token còn hạn', async () => {
    const token = await service.signAccessToken('user-1', 'sess-9');
    await expect(service.verifyAccessToken(token)).resolves.toEqual({ sub: 'user-1', sid: 'sess-9' });
    revoked.add('sess-9');
    await expect(service.verifyAccessToken(token)).rejects.toThrow(UnauthorizedError);
    const other = await service.signAccessToken('user-1', 'sess-10');
    await expect(service.verifyAccessToken(other)).resolves.toEqual({ sub: 'user-1', sid: 'sess-10' });
  });
});
