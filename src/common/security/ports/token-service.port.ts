export interface AccessTokenPayload {
  sub: string; // userId
  /** Id phiên đăng nhập. Token ký trước khi có phiên (bản cũ) không có sid. */
  sid?: string;
}

export const TOKEN_SERVICE = Symbol("TOKEN_SERVICE");

export interface TokenServicePort {
  signAccessToken(userId: string, sessionId?: string): Promise<string>;
  /** Ném UnauthorizedError khi sai chữ ký, hết hạn, hoặc phiên đã bị thu hồi. */
  verifyAccessToken(token: string): Promise<AccessTokenPayload>;
}
