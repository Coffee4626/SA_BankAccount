import { AppError } from "@src/common/domain/errors";

export class AuthCapacityExceededError extends AppError {
  readonly errorCode = "AUTH_CAPACITY_EXCEEDED";
  readonly httpStatus = 503;
  readonly retryAfterSeconds = 1;
  constructor() {
    super("Authentication capacity temporarily exhausted");
  }
}

/** Email này nhập sai mật khẩu quá nhiều lần → tạm khoá đăng nhập. */
export class TooManyLoginAttemptsError extends AppError {
  readonly errorCode = "TOO_MANY_LOGIN_ATTEMPTS";
  readonly httpStatus = 429;
  constructor(readonly retryAfterSeconds: number) {
    super("Too many failed login attempts, retry later");
  }
}

export class EmailAlreadyExistsError extends AppError {
  readonly errorCode = "EMAIL_EXISTS";
  readonly httpStatus = 409;
  constructor() {
    super("Email is already registered");
  }
}
/**
 * Dung CHUNG cho ca 2 truong hop "email khong ton tai" va "sai password"
 * (BR-AUTH: tra cung mot loi 401, khong tiet lo email co ton tai hay khong).
 */
export class InvalidCredentialsError extends AppError {
  readonly errorCode = "INVALID_CREDENTIALS";
  readonly httpStatus = 401;
  constructor() {
    super("Email or password is incorrect");
  }
}

/** Refresh token không hợp lệ, hết hạn, đã dùng, hoặc phiên đã bị thu hồi. Cùng 1 lỗi cho mọi trường hợp. */
export class InvalidRefreshTokenError extends AppError {
  readonly errorCode = "INVALID_REFRESH_TOKEN";
  readonly httpStatus = 401;
  constructor() {
    super("Refresh token is invalid or expired");
  }
}
