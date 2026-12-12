import { plainToInstance, Type } from "class-transformer";
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  Max,
  Min,
  validateSync,
} from "class-validator";
import { DURATION_PATTERN } from "./duration";

/**
 * env.schema.ts - validate TOÀN BỘ biến môi trường bắt buộc lúc app khởi động
 * (dùng với ConfigModule.forRoot({ validate: validateEnv }) trong app.module.ts).
 *
 * Nguyên tắc: app phải fail-fast lúc `docker compose up` nếu thiếu/sai biến môi
 * trường, KHÔNG được start "ngầm" với secret rỗng hoặc giá trị placeholder.
 */

export enum NodeEnv {
  DEVELOPMENT = "development",
  TEST = "test",
  PRODUCTION = "production",
}

class EnvironmentVariables {
  @IsIn([NodeEnv.DEVELOPMENT, NodeEnv.TEST, NodeEnv.PRODUCTION])
  NODE_ENV: NodeEnv = NodeEnv.DEVELOPMENT;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 3000;

  @IsString()
  @IsNotEmpty()
  DATABASE_URL!: string;

  @IsString()
  @IsNotEmpty()
  JWT_ACCESS_SECRET!: string;

  // Access token ngắn hạn; hết hạn thì client dùng refresh token để lấy token mới.
  // Số giây hoặc số + s/m/h/d ("15m", "2h").
  @IsString()
  @Matches(DURATION_PATTERN)
  JWT_ACCESS_TTL = "15m";

  // Refresh token hết hạn sau N ngày không dùng (mỗi lần đổi token thì tính lại).
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  JWT_REFRESH_TTL_DAYS: number = 7;

  @Type(() => Number)
  @IsInt()
  @Min(4)
  @Max(15)
  BCRYPT_ROUNDS: number = 10;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  BCRYPT_MAX_CONCURRENT: number = 2;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  BCRYPT_MAX_QUEUE: number = 4;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  BCRYPT_QUEUE_TIMEOUT_MS: number = 500;

  // Số kết nối PostgreSQL mỗi instance. Nhiều instance: tổng phải <= max_connections - 3.
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(97)
  DB_POOL_MAX: number = 15;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  AUTH_RATE_LIMIT_PER_MINUTE: number = 60;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  LOGIN_MAX_FAILURES: number = 5;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  LOGIN_LOCK_SECONDS: number = 900;
}

export function validateEnv(
  config: Record<string, unknown>,
): EnvironmentVariables {
  const validated = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
  });
  const errors = validateSync(validated, { skipMissingProperties: false });

  if (errors.length > 0) {
    const message = errors
      .map(
        (e) =>
          `  - ${e.property}: ${Object.values(e.constraints ?? {}).join(", ")}`,
      )
      .join("\n");
    throw new Error(`Invalid environment variables:\n${message}`);
  }

  return validated;
}
