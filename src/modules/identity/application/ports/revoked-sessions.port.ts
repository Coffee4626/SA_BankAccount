export const REVOKED_SESSIONS = Symbol("REVOKED_SESSIONS");

/**
 * Danh sách phiên đã thu hồi mà access token của chúng có thể còn hạn.
 * Kiểm ở mỗi request có token, nên phải nhanh (không truy vấn DB).
 */
export interface RevokedSessionsPort {
  add(sessionId: string): void;
  has(sessionId: string): boolean;
}
