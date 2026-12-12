import { Injectable } from "@nestjs/common";
import { PrismaService } from "@src/infrastructure/prisma";
import { LoggerService } from "@src/common/observability";
import { AuditEntryInput, AuditLogPort } from "../../application/ports/audit-log.port";
import { toAuditLogRow } from "./audit-log.mapper";

/** Ghi nhật ký cho request bị từ chối (ngoài transaction). Lỗi ghi chỉ log, không ném. */
@Injectable()
export class PrismaAuditLog implements AuditLogPort {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: LoggerService,
  ) {}

  async record(entry: AuditEntryInput): Promise<void> {
    try {
      await this.prisma.auditLog.create({ data: toAuditLogRow(entry) });
    } catch (error) {
      this.logger.error(
        `Audit log write failed: ${entry.action} ${entry.outcome} ${entry.errorCode ?? ""}`,
        error instanceof Error ? error.stack : undefined,
        PrismaAuditLog.name,
      );
    }
  }
}
