import { RevokedSessionsPort } from "@src/modules/identity/application/ports";

/**
 * Phiên đã thu hồi, giữ trong bộ nhớ đến khi access token dài nhất của phiên hết hạn
 * (JWT_ACCESS_TTL). Sau đó token tự hết hạn, không cần nhớ nữa.
 * Mỗi instance giữ danh sách riêng; khi khởi động nạp lại từ DB (IdentityModule).
 * Nhiều instance cần chia sẻ qua Redis (xem hướng phát triển).
 */
export class InMemoryRevokedSessions implements RevokedSessionsPort {
  private readonly expiresAt = new Map<string, number>();
  private addsSinceSweep = 0;

  constructor(
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  add(sessionId: string): void {
    // Dọn mục đã hết hạn theo lô, không quét cả Map ở mỗi lần thêm.
    if (++this.addsSinceSweep >= 1000) this.sweep();
    this.expiresAt.set(sessionId, this.now() + this.ttlMs);
  }

  has(sessionId: string): boolean {
    const until = this.expiresAt.get(sessionId);
    if (until === undefined) return false;
    if (until > this.now()) return true;
    this.expiresAt.delete(sessionId);
    return false;
  }

  get size(): number {
    return this.expiresAt.size;
  }

  sweep(): void {
    this.addsSinceSweep = 0;
    const now = this.now();
    for (const [id, until] of this.expiresAt) {
      if (until <= now) this.expiresAt.delete(id);
    }
  }
}
