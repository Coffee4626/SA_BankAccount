import { RequestMeta } from "@src/common/audit";

export const SESSION_REPOSITORY = Symbol("SESSION_REPOSITORY");

export type SessionRevokeReason = "LOGOUT" | "LOGOUT_ALL" | "REUSE_DETECTED";

/**
 * Kết quả đổi refresh token:
 * - ROTATED: token hợp lệ, đã đánh dấu đã dùng và lưu token mới cùng phiên.
 * - REUSED: token đã dùng rồi mà vẫn bị gửi lại (dấu hiệu bị đánh cắp).
 * - INVALID: không tồn tại, hết hạn, hoặc phiên đã bị thu hồi.
 */
export type RotateResult =
  | { status: "ROTATED"; sessionId: string; userId: string }
  | { status: "REUSED"; sessionId: string }
  | { status: "INVALID" };

export interface SessionRepositoryPort {
  /** Tạo phiên mới kèm refresh token đầu tiên. Trả id phiên. */
  create(input: { userId: string; tokenHash: string; expiresAt: Date; meta?: RequestMeta }): Promise<string>;
  /** Đổi token cũ lấy token mới trong 1 transaction. Hai request cùng token: chỉ 1 ROTATED. */
  rotate(oldHash: string, newHash: string, newExpiresAt: Date): Promise<RotateResult>;
  /** Thu hồi 1 phiên của user. Trả false nếu không có phiên đang hoạt động. */
  revoke(sessionId: string, userId: string, reason: SessionRevokeReason): Promise<boolean>;
  /** Thu hồi phiên theo id, không cần biết user (dùng khi phát hiện token bị dùng lại). */
  revokeById(sessionId: string, reason: SessionRevokeReason): Promise<void>;
  /** Thu hồi mọi phiên đang hoạt động của user. Trả id các phiên vừa thu hồi. */
  revokeAllForUser(userId: string, reason: SessionRevokeReason): Promise<string[]>;
  /** Id các phiên bị thu hồi từ thời điểm `since` (nạp lại danh sách chặn khi khởi động). */
  findRevokedSince(since: Date): Promise<string[]>;
}
