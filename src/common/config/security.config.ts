import { registerAs } from "@nestjs/config";

/** Giới hạn tần suất cho đăng nhập/đăng ký. Giá trị đã được env.schema.ts kiểm tra. */
export default registerAs("security", () => ({
  // Số request /auth/* tối đa mỗi IP trong 60 giây. 0 = tắt.
  authRateLimitPerMinute: parseInt(process.env.AUTH_RATE_LIMIT_PER_MINUTE ?? "60", 10),
  // Sai mật khẩu quá số lần này trong LOGIN_LOCK_SECONDS → khoá email đó. 0 = tắt.
  loginMaxFailures: parseInt(process.env.LOGIN_MAX_FAILURES ?? "5", 10),
  loginLockSeconds: parseInt(process.env.LOGIN_LOCK_SECONDS ?? "900", 10),
}));
