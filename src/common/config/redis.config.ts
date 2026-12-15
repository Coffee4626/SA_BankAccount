import { registerAs } from "@nestjs/config";

/** Redis dùng chung giữa các tiến trình API. url rỗng = không dùng Redis. */
export default registerAs("redis", () => ({
  url: process.env.REDIS_URL || undefined,
}));
