import { registerAs } from "@nestjs/config";

export default registerAs("database", () => ({
  url: process.env.DATABASE_URL,
  poolMax: parseInt(process.env.DB_POOL_MAX ?? "15", 10),
}));
