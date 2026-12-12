import type { RevokedSessionsPort, SessionRepositoryPort } from "@src/modules/identity/application/ports";
import { InvalidRefreshTokenError } from "@src/modules/identity/domain/errors";
import type { SessionIssuer, TokenPair } from "./session-issuer";

/**
 * Đổi refresh token lấy cặp token mới. Mỗi refresh token chỉ dùng được 1 lần.
 * Token đã dùng bị gửi lại → coi như bị lộ: thu hồi cả phiên (access token của phiên
 * cũng bị chặn ngay), cả kẻ gian lẫn chủ tài khoản phải đăng nhập lại.
 */
export class RefreshSessionUseCase {
  constructor(
    private readonly issuer: SessionIssuer,
    private readonly sessions: SessionRepositoryPort,
    private readonly revoked: RevokedSessionsPort,
  ) {}

  async execute(command: { refreshToken: string }): Promise<TokenPair> {
    const { result, pair } = await this.issuer.rotate(command.refreshToken);
    if (result.status === "ROTATED" && pair) return pair;
    if (result.status === "REUSED") {
      await this.sessions.revokeById(result.sessionId, "REUSE_DETECTED");
      this.revoked.add(result.sessionId);
    }
    throw new InvalidRefreshTokenError();
  }
}
