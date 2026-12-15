export const LOGIN_ATTEMPTS = Symbol("LOGIN_ATTEMPTS");

/**
 * Theo dõi số lần đăng nhập sai theo email để chặn dò mật khẩu.
 * Áp dụng cả với email không tồn tại, để hành vi khoá không lộ email nào có thật.
 * Async vì bộ đếm có thể nằm ở Redis (dùng chung giữa các tiến trình).
 */
export interface LoginAttemptsPort {
  /** Ném TooManyLoginAttemptsError nếu email đang bị khoá. */
  assertNotLocked(email: string): Promise<void>;
  recordFailure(email: string): Promise<void>;
  reset(email: string): Promise<void>;
}
