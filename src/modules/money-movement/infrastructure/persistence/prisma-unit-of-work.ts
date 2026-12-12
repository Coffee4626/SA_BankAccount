import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "@src/infrastructure/prisma";
import {
  AccountSnapshot,
  CreateTransactionEntryInput,
  CreateTransferInput,
  MoneyMovementTransactionContext,
  TransactionEntryRecord,
  TransferRecord,
  UnitOfWorkPort,
} from "../../application/ports/unit-of-work.port";
import { AuditEntryInput } from "../../application/ports/audit-log.port";
import { toAuditLogRow } from "./audit-log.mapper";


type PrismaTx = Prisma.TransactionClient;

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

        updateBalance: async (
          accountId: string,
          newBalance: string,
        ): Promise<void> => {
          await tx.bankAccount.update({
            where: { id: accountId },
            data: { currentBalance: newBalance },
          });

        },
      },

      transactions: {
        create: async (
          input: CreateTransactionEntryInput,
        ): Promise<TransactionEntryRecord> => {
          const record = await tx.financialTransaction.create({
            data: {
              accountId: input.accountId,
              transferId: input.transferId ?? null,
              transactionType: input.transactionType,
              referenceType: input.referenceType,
              amount: input.amount,
              balanceAfter: input.balanceAfter,
              description: input.description ?? null,
              idempotencyKey: input.idempotencyKey ?? null,
            },
          });
          return toTransactionEntryRecord(record);
        },

        findByAccountAndIdempotencyKey: async (
          accountId: string,
          idempotencyKey: string,
        ): Promise<TransactionEntryRecord | null> => {
          const record = await tx.financialTransaction.findUnique({
            where: { uq_transaction_idempotency: { accountId, idempotencyKey } },
          });
          return record ? toTransactionEntryRecord(record) : null;
        },

        createMany: async (
          inputs: CreateTransactionEntryInput[],
        ): Promise<void> => {
          await tx.financialTransaction.createMany({
            data: inputs.map((input) => ({
              accountId: input.accountId,
              transferId: input.transferId ?? null,
              transactionType: input.transactionType,
              referenceType: input.referenceType,
              amount: input.amount,
              balanceAfter: input.balanceAfter,
              description: input.description ?? null,
            })),
          });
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

        create: async (input: CreateTransferInput): Promise<TransferRecord> => {
          const record = await tx.transfer.create({
            data: {
              sourceAccountId: input.sourceAccountId,
              destinationAccountId: input.destinationAccountId,
              initiatedByUserId: input.initiatedByUserId,
              amount: input.amount,
              description: input.description ?? null,
              idempotencyKey: input.idempotencyKey,
            },
          });
          return toTransferRecord(record);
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
