import { Global, Inject, Module, OnApplicationShutdown } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import Redis from "ioredis";
import { redisConfig } from "@src/common/config";
import { LoggerService } from "@src/common/observability";

/** Client Redis dùng chung, hoặc null khi không đặt REDIS_URL (chạy 1 tiến trình). */
export const REDIS_CLIENT = Symbol("REDIS_CLIENT");
export type RedisClient = Redis | null;

/**
 * Lệnh lỗi nhanh thay vì treo request khi Redis chậm hoặc mất kết nối:
 * mỗi lệnh tối đa 500 ms, thử lại 1 lần. Nơi gọi tự quyết định khi lỗi (xem RedisWindowCounter).
 */
export function createRedisClient(url: string, logger?: LoggerService): Redis {
  const client = new Redis(url, {
    maxRetriesPerRequest: 1,
    commandTimeout: 500,
    connectTimeout: 2000,
  });
  client.on("error", (error: Error) => logger?.error(`Redis error: ${error.message}`, undefined, "Redis"));
  return client;
}

@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      useFactory: async (config: ConfigType<typeof redisConfig>, logger: LoggerService): Promise<RedisClient> => {
        if (!config.url) return null;
        const client = createRedisClient(config.url, logger);
        await client.ping(); // khởi động thất bại nếu Redis không tới được
        return client;
      },
      inject: [redisConfig.KEY, LoggerService],
    },
  ],
  exports: [REDIS_CLIENT],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS_CLIENT) private readonly client: RedisClient) {}

  async onApplicationShutdown(): Promise<void> {
    await this.client?.quit().catch(() => undefined);
  }
}
