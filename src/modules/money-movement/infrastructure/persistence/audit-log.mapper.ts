import { Prisma } from "@prisma/client";
import { AuditEntryInput } from "../../application/ports/audit-log.port";

export function toAuditLogRow(entry: AuditEntryInput): Prisma.AuditLogUncheckedCreateInput {
  return {
    action: entry.action,
    outcome: entry.outcome,
    userId: entry.userId,
    accountId: entry.accountId ?? null,
    counterparty: entry.counterparty ?? null,
    amount: entry.amount ?? null,
    referenceId: entry.referenceId ?? null,
    errorCode: entry.errorCode ?? null,
    idempotencyKey: entry.idempotencyKey ?? null,
    ip: entry.meta?.ip?.slice(0, 64) ?? null,
    userAgent: entry.meta?.userAgent?.slice(0, 256) ?? null,
    requestId: entry.meta?.requestId?.slice(0, 64) ?? null,
  };
}
