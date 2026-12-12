import { createHash, randomBytes } from "node:crypto";
import type { RequestMeta } from "@src/common/audit";
import type { TokenServicePort } from "@src/common/security/ports";
import type { RotateResult, SessionRepositoryPort } from "@src/modules/identity/application/ports";

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}

/** SHA-256 hex của refresh token. DB chỉ giữ giá trị này. */
export function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Tạo phiên và cặp token; đổi refresh token. Dùng chung cho đăng nhập và refresh. */
export class SessionIssuer {
  constructor(
    private readonly sessions: SessionRepositoryPort,
    private readonly tokens: TokenServicePort,
    private readonly refreshTtlDays: number,
    private readonly now: () => number = Date.now,
  ) {}

  async start(userId: string, meta?: RequestMeta): Promise<TokenPair> {
    const { token, hash, expiresAt } = this.newRefreshToken();
    const sessionId = await this.sessions.create({ userId, tokenHash: hash, expiresAt, meta });
    const accessToken = await this.tokens.signAccessToken(userId, sessionId);
    return { accessToken, refreshToken: token, refreshTokenExpiresAt: expiresAt };
  }

  async rotate(refreshToken: string): Promise<{ result: RotateResult; pair?: TokenPair }> {
    const next = this.newRefreshToken();
    const result = await this.sessions.rotate(hashRefreshToken(refreshToken), next.hash, next.expiresAt);
    if (result.status !== "ROTATED") return { result };
    const accessToken = await this.tokens.signAccessToken(result.userId, result.sessionId);
    return { result, pair: { accessToken, refreshToken: next.token, refreshTokenExpiresAt: next.expiresAt } };
  }

  private newRefreshToken() {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(this.now() + this.refreshTtlDays * 86_400_000);
    return { token, hash: hashRefreshToken(token), expiresAt };
  }
}
