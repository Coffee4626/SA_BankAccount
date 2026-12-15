/** Thông tin request dùng cho nhật ký kiểm toán. Mọi trường đều có thể thiếu. */
export interface RequestMeta {
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}
