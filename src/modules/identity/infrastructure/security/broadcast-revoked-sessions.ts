import { OnModuleDestroy } from "@nestjs/common";
import type Redis from "ioredis";
import { RevokedSessionsPort } from "@src/modules/identity/application/ports";
import { InMemoryRevokedSessions } from "./in-memory-revoked-sessions";

export const REVOKED_SESSIONS_CHANNEL = "bank:revoked-sessions";

/**
 * Danh sách phiên thu hồi dùng chung giữa các tiến trình qua Redis pub/sub.
 *
 * - Mỗi tiến trình vẫn giữ Map riêng: kiểm token ở mỗi request không tốn lượt gọi Redis.
 * - Thu hồi ở tiến trình A → publish id → mọi tiến trình (kể cả A) thêm vào Map của mình.
 * - Tiến trình mới khởi động: subscribe trước, rồi mới nạp từ DB → không lọt phiên nào.
 * - Độ trễ lan truyền cỡ dưới 1 ms trong cùng máy. Redis mất kết nối thì tiến trình khác
 *   chỉ biết khi khởi động lại (nạp từ DB); token tự hết hạn sau JWT_ACCESS_TTL.
 */
export class BroadcastRevokedSessions implements RevokedSessionsPort, OnModuleDestroy {
  private constructor(
    private readonly local: InMemoryRevokedSessions,
    private readonly publisher: Redis,
    private readonly subscriber: Redis,
    private readonly onError: (error: unknown) => void,
  ) {}

  static async create(
    local: InMemoryRevokedSessions,
    redis: Redis,
    onError: (error: unknown) => void = () => undefined,
  ): Promise<BroadcastRevokedSessions> {
    const subscriber = redis.duplicate();
    subscriber.on("message", (_channel: string, sessionId: string) => local.add(sessionId));
    subscriber.on("error", onError);
    await subscriber.subscribe(REVOKED_SESSIONS_CHANNEL);
    return new BroadcastRevokedSessions(local, redis, subscriber, onError);
  }

  add(sessionId: string): void {
    this.local.add(sessionId);
    this.publisher.publish(REVOKED_SESSIONS_CHANNEL, sessionId).catch(this.onError);
  }

  has(sessionId: string): boolean {
    return this.local.has(sessionId);
  }

  async onModuleDestroy(): Promise<void> {
    await this.subscriber.quit().catch(() => undefined);
  }
}
