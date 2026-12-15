import { registerAs } from "@nestjs/config";
import { parseDurationSeconds } from "./duration";

/**
 * Access token (JWT, ngắn hạn) + refresh token (chuỗi ngẫu nhiên, lưu hash trong DB).
 * Giá trị đã được env.schema.ts kiểm tra lúc khởi động.
 */
export default registerAs("jwt", () => {
  const accessTtl = process.env.JWT_ACCESS_TTL ?? "15m";
  return {
    accessSecret: process.env.JWT_ACCESS_SECRET,
    accessTtl,
    accessTtlSeconds: parseDurationSeconds(accessTtl),
    refreshTtlDays: parseInt(process.env.JWT_REFRESH_TTL_DAYS ?? "7", 10),
  };
});
