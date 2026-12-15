import type { RevokedSessionsPort, SessionRepositoryPort } from "@src/modules/identity/application/ports";

export interface LogoutCommand {
  userId: string;
  /** sid trong access token. Token cũ không có sid: không có phiên nào để thu hồi. */
  sessionId?: string;
  /** true: thu hồi mọi phiên của user (đăng xuất khỏi mọi thiết bị). */
  allSessions?: boolean;
}

/** Thu hồi phiên: refresh token không đổi được nữa, access token bị chặn ngay. */
export class LogoutUseCase {
  constructor(
    private readonly sessions: SessionRepositoryPort,
    private readonly revoked: RevokedSessionsPort,
  ) {}

  async execute(command: LogoutCommand): Promise<{ revokedSessions: number }> {
    if (command.allSessions) {
      const ids = await this.sessions.revokeAllForUser(command.userId, "LOGOUT_ALL");
      ids.forEach((id) => this.revoked.add(id));
      if (command.sessionId) this.revoked.add(command.sessionId);
      return { revokedSessions: ids.length };
    }
    if (!command.sessionId) return { revokedSessions: 0 };
    const done = await this.sessions.revoke(command.sessionId, command.userId, "LOGOUT");
    this.revoked.add(command.sessionId);
    return { revokedSessions: done ? 1 : 0 };
  }
}
