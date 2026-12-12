import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "@src/infrastructure/prisma/prisma.service";
import type { RequestMeta } from "@src/common/audit";
import {
  RotateResult,
  SessionRepositoryPort,
  SessionRevokeReason,
} from "@src/modules/identity/application/ports";

@Injectable()
export class PrismaSessionRepository implements SessionRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: { userId: string; tokenHash: string; expiresAt: Date; meta?: RequestMeta }): Promise<string> {
    const session = await this.prisma.authSession.create({
      data: {
        userId: input.userId,
        ip: input.meta?.ip?.slice(0, 64) ?? null,
        userAgent: input.meta?.userAgent?.slice(0, 256) ?? null,
        refreshTokens: { create: { tokenHash: input.tokenHash, expiresAt: input.expiresAt } },
      },
      select: { id: true },
    });
    return session.id;
  }

  async rotate(oldHash: string, newHash: string, newExpiresAt: Date): Promise<RotateResult> {
    return this.prisma.$transaction(async (tx) => {
      // Một câu UPDATE: chỉ token chưa dùng, còn hạn, phiên chưa thu hồi mới đổi được.
      // Hai request cùng token: request sau chờ khoá dòng rồi thấy used_at đã có → 0 dòng.
      const rows = await tx.$queryRaw<{ sessionId: string; userId: string }[]>(Prisma.sql`
        UPDATE refresh_tokens rt
        SET used_at = now()
        FROM auth_sessions s
        WHERE rt.token_hash = ${oldHash}
          AND rt.used_at IS NULL
          AND rt.expires_at > now()
          AND s.id = rt.session_id
          AND s.revoked_at IS NULL
        RETURNING rt.session_id AS "sessionId", s.user_id AS "userId"
      `);
      const rotated = rows[0];
      if (rotated) {
        await tx.refreshToken.create({
          data: { sessionId: rotated.sessionId, tokenHash: newHash, expiresAt: newExpiresAt },
        });
        return { status: "ROTATED", ...rotated };
      }
      const existing = await tx.refreshToken.findUnique({
        where: { tokenHash: oldHash },
        select: { sessionId: true, usedAt: true },
      });
      if (existing?.usedAt) return { status: "REUSED", sessionId: existing.sessionId };
      return { status: "INVALID" };
    });
  }

  async revoke(sessionId: string, userId: string, reason: SessionRevokeReason): Promise<boolean> {
    const { count } = await this.prisma.authSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date(), revokeReason: reason },
    });
    return count > 0;
  }

  async revokeById(sessionId: string, reason: SessionRevokeReason): Promise<void> {
    await this.prisma.authSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date(), revokeReason: reason },
    });
  }

  async revokeAllForUser(userId: string, reason: SessionRevokeReason): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
      UPDATE auth_sessions
      SET revoked_at = now(), revoke_reason = ${reason}::"SessionRevokeReason"
      WHERE user_id = ${userId} AND revoked_at IS NULL
      RETURNING id
    `);
    return rows.map((r) => r.id);
  }

  async findRevokedSince(since: Date): Promise<string[]> {
    const rows = await this.prisma.authSession.findMany({
      where: { revokedAt: { gte: since } },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }
}
