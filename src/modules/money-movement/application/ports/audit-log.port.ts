import { RequestMeta } from "@src/common/audit";

export const AUDIT_LOG = Symbol("AUDIT_LOG");

export type AuditAction = "CASH_DEPOSIT" | "CASH_WITHDRAWAL" | "TRANSFER";
export type AuditOutcome = "SUCCEEDED" | "REPLAYED" | "REJECTED";

export interface AuditEntryInput {
  action: AuditAction;
  outcome: AuditOutcome;
  userId: string;
  accountId?: string | null;
  /** Chuyển tiền: số tài khoản nhận. */
  counterparty?: string | null;
  amount?: string | null;
  /** Id giao dịch hoặc id lệnh chuyển. */
  referenceId?: string | null;
  errorCode?: string | null;
  idempotencyKey?: string | null;
  meta?: RequestMeta;
}

/**
 * Ghi nhật ký NGOÀI transaction: dùng cho request bị từ chối (transaction đã rollback).
 * Không được ném lỗi: lỗi ghi nhật ký không được che lỗi gốc trả cho client.
 * Giao dịch thành công ghi qua ctx.audit, trong cùng transaction với tiền.
 */
export interface AuditLogPort {
  record(entry: AuditEntryInput): Promise<void>;
}
