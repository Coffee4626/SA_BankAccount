import { AppError } from '../../../../common/domain/errors/app.error';
import { AuditEntryInput, AuditLogPort } from '../ports/audit-log.port';

type RejectedEntry = Omit<AuditEntryInput, 'outcome' | 'errorCode' | 'referenceId'>;

/**
 * Ghi request bị từ chối. Gọi sau khi transaction đã rollback.
 * errorCode = mã lỗi nghiệp vụ (vd. INSUFFICIENT_FUNDS); lỗi khác ghi INTERNAL_ERROR.
 */
export async function recordRejection(
  auditLog: AuditLogPort | undefined,
  entry: RejectedEntry,
  error: unknown,
): Promise<void> {
  if (!auditLog) return;
  const errorCode = error instanceof AppError ? error.errorCode : 'INTERNAL_ERROR';
  await auditLog.record({ ...entry, outcome: 'REJECTED', errorCode });
}
