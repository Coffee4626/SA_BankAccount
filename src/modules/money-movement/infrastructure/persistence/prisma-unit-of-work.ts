import { randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "@src/infrastructure/prisma";
import {
  AccountSnapshot,
  MoneyMovementTransactionContext,
  SucceededAuditInput,
  TransactionEntryRecord,
  TransferRecord,
  UnitOfWorkPort,
} from "../../application/ports/unit-of-work.port";
import { AuditEntryInput } from "../../application/ports/audit-log.port";
import { toAuditLogRow } from "./audit-log.mapper";


type PrismaTx = Prisma.TransactionClient;

type RawEntryRow = Parameters<typeof toTransactionEntryRecord>[0];
type RawTransferRow = Parameters<typeof toTransferRecord>[0];

const ENTRY_SELECT = Prisma.sql`
  id,
  account_id AS "accountId",
  transfer_id AS "transferId",
  transaction_type::text AS "transactionType",
  reference_type::text AS "referenceType",
  amount::text AS amount,
  balance_after::text AS "balanceAfter",
  status::text AS status,
  description,
  idempotency_key AS "idempotencyKey",
  created_at AS "createdAt"`;

const AUDIT_COLUMNS = Prisma.sql`action, outcome, user_id, account_id, counterparty, amount,
  idempotency_key, ip, user_agent, request_id, reference_id`;

/** Giá trị nhật ký theo đúng thứ tự AUDIT_COLUMNS, trừ reference_id (lấy từ dòng vừa ghi). */
function auditValues(entry: SucceededAuditInput): Prisma.Sql {
  const row = toAuditLogRow({ ...entry, outcome: "SUCCEEDED" });
  return Prisma.sql`${row.action}::"AuditAction", ${row.outcome}::"AuditOutcome", ${row.userId},
    ${row.accountId}::text, ${row.counterparty}::text, ${row.amount}::numeric,
    ${row.idempotencyKey}::text, ${row.ip}::text, ${row.userAgent}::text, ${row.requestId}::text`;
}

interface RawAccountLockRow {
  id: string;
  userId: string;
  currentBalance: string;
  status: "ACTIVE" | "CLOSED";
}

// Prisma tra cot DECIMAL ve dang Prisma.Decimal. Port khai bao tien la string,
// nen doi sang string ngay tai adapter (truoc day dung "as unknown as" nen
// runtime van la Decimal, lam so sanh "=== '500000'" o tang tren bi sai).
type DecimalLike = { toString(): string };

function toTransactionEntryRecord(record: {
  id: string;
  accountId: string;
  transferId: string | null;
  transactionType: TransactionEntryRecord['transactionType'];
  referenceType: TransactionEntryRecord['referenceType'];
  amount: DecimalLike;
  balanceAfter: DecimalLike;
  status: string;
  description: string | null;
  idempotencyKey?: string | null;
  createdAt: Date;
}): TransactionEntryRecord {
  return {
    ...record,
    amount: record.amount.toString(),
    balanceAfter: record.balanceAfter.toString(),
  };
}

function toTransferRecord(record: {
  id: string;
  sourceAccountId: string;
  destinationAccountId: string;
  initiatedByUserId: string;
  amount: DecimalLike;
  description: string | null;
  idempotencyKey: string;
  status: string;
  createdAt: Date;
}): TransferRecord {
  return { ...record, amount: record.amount.toString() };
}

@Injectable()
export class PrismaUnitOfWork implements UnitOfWorkPort {
  constructor(private readonly prisma: PrismaService) { }

  async execute<T>(
    work: (ctx: MoneyMovementTransactionContext) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      const ctx = this.buildContext(tx);
      return work(ctx);
    });
  }

  private buildContext(tx: PrismaTx): MoneyMovementTransactionContext {
    return {
      accounts: {
        lockForUpdate: async (
          accountId: string,
        ): Promise<AccountSnapshot | null> => {
          const rows = await tx.$queryRaw<RawAccountLockRow[]>(
            Prisma.sql`
              SELECT  
                id,
                user_id AS "userId",
                current_balance::text AS "currentBalance",
                status  
              FROM bank_accounts
              WHERE id = ${accountId}
              FOR UPDATE
            `,
          );
          return rows[0] ?? null;
        },

        lockPairForUpdate: async (
          firstId: string,
          secondId: string,
        ): Promise<[AccountSnapshot | null, AccountSnapshot | null]> => {
          const rows = await tx.$queryRaw<RawAccountLockRow[]>(
            Prisma.sql`
              SELECT
                id,
                user_id AS "userId",
                current_balance::text AS "currentBalance",
                status
              FROM bank_accounts
              WHERE id IN (${firstId}, ${secondId})
              ORDER BY id ASC
              FOR UPDATE
            `,
          );
          const byId = new Map(rows.map((r) => [r.id, r]));
          return [byId.get(firstId) ?? null, byId.get(secondId) ?? null];
        },

        findByAccountNumber: async (
          accountNumber: string,
        ): Promise<AccountSnapshot | null> => {
          const acc = await tx.bankAccount.findUnique({
            where: { accountNumber },
            select: {
              id: true,
              userId: true,
              currentBalance: true,
              status: true,
              accountNumber: true,
            },
          });
          if (!acc) return null;
          return {
            id: acc.id,
            userId: acc.userId,
            currentBalance: acc.currentBalance.toString(),
            status: acc.status as "ACTIVE" | "CLOSED",
            accountNumber: acc.accountNumber,
          };
        },

      },

      transactions: {
        findByAccountAndIdempotencyKey: async (
          accountId: string,
          idempotencyKey: string,
        ): Promise<TransactionEntryRecord | null> => {
          const record = await tx.financialTransaction.findUnique({
            where: { uq_transaction_idempotency: { accountId, idempotencyKey } },
          });
          return record ? toTransactionEntryRecord(record) : null;
        },

      },

      transfers: {
        findBySourceAndIdempotencyKey: async (
          sourceAccountId: string,
          idempotencyKey: string,
        ): Promise<TransferRecord | null> => {
          const record = await tx.transfer.findUnique({
            where: {
              uq_transfer_idempotency: {
                sourceAccountId,
                idempotencyKey,
              },
            },
          });
          return record ? toTransferRecord(record) : null;
        },
      },

      ledger: {
        recordCash: async ({ entry, audit }) => {
          const id = randomUUID();
          // Data-modifying CTE: 3 lệnh ghi trong 1 câu, 1 lượt gửi/nhận với DB.
          const rows = await tx.$queryRaw<RawEntryRow[]>(Prisma.sql`
            WITH account AS (
              UPDATE bank_accounts
              SET current_balance = ${entry.balanceAfter}::numeric, updated_at = now()
              WHERE id = ${entry.accountId}
              RETURNING id
            ), entry AS (
              INSERT INTO financial_transactions
                (id, account_id, transaction_type, reference_type, amount, balance_after, description, idempotency_key)
              SELECT ${id}, account.id, ${entry.transactionType}::"TransactionType", ${entry.referenceType}::"ReferenceType",
                     ${entry.amount}::numeric, ${entry.balanceAfter}::numeric,
                     ${entry.description ?? null}::text, ${entry.idempotencyKey ?? null}::text
              FROM account
              RETURNING *
            ), audit AS (
              INSERT INTO audit_logs (${AUDIT_COLUMNS})
              SELECT ${auditValues(audit)}, entry.id
              FROM entry
            )
            SELECT ${ENTRY_SELECT} FROM entry
          `);
          if (!rows[0]) throw new Error(`Account ${entry.accountId} not found while recording cash`);
          return toTransactionEntryRecord(rows[0]);
        },

        recordTransfer: async ({ transfer, sourceBalanceAfter, destinationBalanceAfter, audit }) => {
          const [transferId, debitId, creditId] = [randomUUID(), randomUUID(), randomUUID()];
          const rows = await tx.$queryRaw<RawTransferRow[]>(Prisma.sql`
            WITH source AS (
              UPDATE bank_accounts
              SET current_balance = ${sourceBalanceAfter}::numeric, updated_at = now()
              WHERE id = ${transfer.sourceAccountId}
              RETURNING id
            ), destination AS (
              UPDATE bank_accounts
              SET current_balance = ${destinationBalanceAfter}::numeric, updated_at = now()
              WHERE id = ${transfer.destinationAccountId}
              RETURNING id
            ), transfer AS (
              INSERT INTO transfers
                (id, source_account_id, destination_account_id, initiated_by_user_id, amount, description, idempotency_key)
              SELECT ${transferId}, source.id, destination.id, ${transfer.initiatedByUserId},
                     ${transfer.amount}::numeric, ${transfer.description ?? null}::text, ${transfer.idempotencyKey}
              FROM source, destination
              RETURNING *
            ), entries AS (
              INSERT INTO financial_transactions
                (id, account_id, transfer_id, transaction_type, reference_type, amount, balance_after, description)
              SELECT ${debitId}, t.source_account_id, t.id, 'DEBIT'::"TransactionType", 'TRANSFER_OUT'::"ReferenceType",
                     t.amount, ${sourceBalanceAfter}::numeric, t.description
              FROM transfer t
              UNION ALL
              SELECT ${creditId}, t.destination_account_id, t.id, 'CREDIT'::"TransactionType", 'TRANSFER_IN'::"ReferenceType",
                     t.amount, ${destinationBalanceAfter}::numeric, t.description
              FROM transfer t
            ), audit AS (
              INSERT INTO audit_logs (${AUDIT_COLUMNS})
              SELECT ${auditValues(audit)}, transfer.id
              FROM transfer
            )
            SELECT
              id,
              source_account_id AS "sourceAccountId",
              destination_account_id AS "destinationAccountId",
              initiated_by_user_id AS "initiatedByUserId",
              amount::text AS amount,
              description,
              idempotency_key AS "idempotencyKey",
              status::text AS status,
              created_at AS "createdAt"
            FROM transfer
          `);
          if (!rows[0]) throw new Error("Source or destination account not found while recording transfer");
          return toTransferRecord(rows[0]);
        },
      },

      audit: {
        record: async (entry: AuditEntryInput): Promise<void> => {
          await tx.auditLog.create({ data: toAuditLogRow(entry) });
        },
      },
    };
  }
}
