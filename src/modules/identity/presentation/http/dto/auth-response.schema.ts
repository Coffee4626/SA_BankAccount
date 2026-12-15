import { objectSchema, uuidSchema, dateSchema } from '@src/common/http/swagger/response.schemas';

export const userResponseSchema = objectSchema({
  id: uuidSchema,
  email: { type: 'string', format: 'email', example: 'customer@example.com' },
  fullName: { type: 'string', example: 'Nguyen Van A' },
  createAt: dateSchema,
});
const accessTokenSchema = { type: 'string', description: 'JWT dùng trong Authorization: Bearer <token>. Sống JWT_ACCESS_TTL (mặc định 15 phút).' } as const;
const refreshTokenSchema = { type: 'string', description: 'Dùng 1 lần ở POST /auth/refresh để lấy cặp token mới. Gửi lại token đã dùng → cả phiên bị thu hồi.' } as const;

export const loginResponseSchema = objectSchema({
  accessToken: accessTokenSchema,
  refreshToken: refreshTokenSchema,
  refreshTokenExpiresAt: dateSchema,
  user: userResponseSchema,
});
export const tokenPairResponseSchema = objectSchema({
  accessToken: accessTokenSchema,
  refreshToken: refreshTokenSchema,
  refreshTokenExpiresAt: dateSchema,
});
export const logoutResponseSchema = objectSchema({
  revokedSessions: { type: 'integer', example: 1, description: 'Số phiên vừa thu hồi.' },
});
