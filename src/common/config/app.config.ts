import { registerAs } from "@nestjs/config";

/**
 * Dùng qua ConfigService: configService.get<number>('app.port')
 * (namespace 'app' tự động lấy từ tên tham số đầu tiên của registerAs).
 */
export default registerAs("app", () => ({
  port: parseInt(process.env.PORT ?? "3000", 10),
  globalPrefix: "api/v1",
  bcryptRounds: parseInt(process.env.BCRYPT_ROUNDS ?? "10", 10),
  bcryptMaxConcurrent: parseInt(process.env.BCRYPT_MAX_CONCURRENT ?? "2", 10),
  bcryptMaxQueue: parseInt(process.env.BCRYPT_MAX_QUEUE ?? "4", 10),
  bcryptQueueTimeoutMs: parseInt(process.env.BCRYPT_QUEUE_TIMEOUT_MS ?? "500", 10),
}));
