import { Inject, Injectable } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import * as jwt from "jsonwebtoken";
import {
  AccessTokenPayload,
  TokenServicePort,
} from "@src/common/security/ports";
import { UnauthorizedError } from "@src/common/domain/errors";
import { jwtConfig } from "@src/common/config";
import {
  REVOKED_SESSIONS,
  type RevokedSessionsPort,
} from "@src/modules/identity/application/ports/revoked-sessions.port";

/**
 * Implementation THAT cua TokenServicePort (interface o common/).
 * AccessTokenGuard (dung cho MOI route protected) phu thuoc vao no qua DI token TOKEN_SERVICE.
 */
@Injectable()
export class JwtTokenService implements TokenServicePort {
  constructor(
    @Inject(jwtConfig.KEY)
    private readonly config: Pick<ConfigType<typeof jwtConfig>, "accessSecret" | "accessTtl">,
    @Inject(REVOKED_SESSIONS)
    private readonly revoked: RevokedSessionsPort,
  ) {}

  async signAccessToken(userId: string, sessionId?: string): Promise<string> {
    return jwt.sign(
      sessionId ? { sub: userId, sid: sessionId } : { sub: userId },
      this.config.accessSecret as string,
      {
        expiresIn: this.config.accessTtl,
        algorithm: "HS256",
      } as jwt.SignOptions,
    );
  }

  async verifyAccessToken(token: string): Promise<AccessTokenPayload> {
    let payload: { sub: string; sid?: unknown };
    try {
      // Chỉ chấp nhận đúng thuật toán đã dùng để ký, không để token tự chọn thuật toán.
      payload = jwt.verify(token, this.config.accessSecret as string, {
        algorithms: ["HS256"],
      }) as { sub: string; sid?: unknown };
    } catch {
      // KHONG phan biet "het han" vs "sai chu ky" ra response - cung 1 loi 401 chung
      throw new UnauthorizedError("INVALID_TOKEN");
    }
    const sid = typeof payload.sid === "string" ? payload.sid : undefined;
    // Phiên đã đăng xuất/thu hồi: chặn ngay, không chờ token hết hạn. Tra Map, không tốn DB.
    if (sid && this.revoked.has(sid)) {
      throw new UnauthorizedError("INVALID_TOKEN");
    }
    return sid ? { sub: payload.sub, sid } : { sub: payload.sub };
  }
}
