import { AppError, ErrorDetail } from "./app.error";

/**
 * Các error trong file này KHÔNG thuộc về một business module cụ thể nào
 * (identity / accounts / money-movement) mà thuộc về hạ tầng cross-cutting
 * (ValidationPipe, AccessTokenGuard).
 *
 * Error nghiệp vụ riêng của từng module (AccountNotFoundError, InsufficientFundsError,
 * EmailAlreadyExistsError, IdempotencyKeyReusedError...) PHẢI khai báo trong domain/errors
 * của chính module đó, KHÔNG thêm vào file này để tránh common/ phình to và bị mọi module
 * cùng sửa (chính là điều cần tránh giữa 3 người).
 *
 * Phase 1 không có rate limit. Đợt cải tiến thêm RateLimitedError (429) cho giới hạn
 * tần suất theo IP (dùng chung, không thuộc riêng module nào).
 */

export class ValidationError extends AppError {
  readonly errorCode = "VALIDATION_ERROR";
  readonly httpStatus = 400;
  constructor(details: ErrorDetail[]) {
    super("Request validation failed", details);
  }
}

export class UnauthorizedError extends AppError {
  readonly errorCode = "UNAUTHORIZED";
  readonly httpStatus = 401;
  constructor(
    // reason chỉ phục vụ log nội bộ, KHÔNG bao giờ được đưa vào response ra client
    // (theo BR-AUTH: token sai chữ ký / hết hạn / thiếu đều trả cùng 1 lỗi 401 chung).
    reason:
      | "MISSING_TOKEN"
      | "INVALID_TOKEN"
      | "EXPIRED_TOKEN" = "INVALID_TOKEN",
  ) {
    super(`Access token rejected: ${reason}`);
  }
}

/** Vượt giới hạn số request trong một khoảng thời gian (theo IP). */
export class RateLimitedError extends AppError {
  readonly errorCode = "RATE_LIMITED";
  readonly httpStatus = 429;
  constructor(readonly retryAfterSeconds: number) {
    super("Too many requests, retry later");
  }
}
