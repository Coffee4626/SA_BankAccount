import { 
  UnitOfWorkPort, 
  MoneyMovementTransactionContext, 
  AccountSnapshot,
  TransferRecord,
  TransactionEntryRecord  
} from '../../../src/modules/money-movement/application/ports/unit-of-work.port';
import { AuditEntryInput } from '../../../src/modules/money-movement/application/ports/audit-log.port';

export class FakeUnitOfWork implements UnitOfWorkPort {
    public accountsDb = new Map<string, AccountSnapshot>();
    public transfersDb = new Map<string, TransferRecord>();
    public transactionsDb = new Map<string, TransactionEntryRecord>();
    /** Nhật ký ghi trong transaction. Bị xoá nếu work ném lỗi (giống rollback). */
    public auditDb: AuditEntryInput[] = [];

    async execute<T>(
        work: (ctx: MoneyMovementTransactionContext) => Promise<T>
    ): Promise<T> {
      const pendingAudit: AuditEntryInput[] = [];
      const ctx: MoneyMovementTransactionContext = {
        accounts: {
          lockForUpdate: async (accountId) => {
            return this.accountsDb.get(accountId) || null;
          },
          lockPairForUpdate: async (firstId, secondId) => {
            return [
              this.accountsDb.get(firstId) || null,
              this.accountsDb.get(secondId) || null,
            ];
          },
          findByAccountNumber: async (accountNumber) => {
            for (const acc of this.accountsDb.values()) {
              if (acc.accountNumber === accountNumber) {
                return acc;
              }
            }
            return null;
          },
          updateBalance: async(accountId, newBalance) => {
            const acc = this.accountsDb.get(accountId);
            if (acc) {
              acc.currentBalance = newBalance;
            }
          }
        },
        transactions: {
          findByAccountAndIdempotencyKey: async (accountId, idempotencyKey) => {
            for (const tx of this.transactionsDb.values()) {
              if (tx.accountId === accountId && tx.idempotencyKey === idempotencyKey) return tx;
            }
            return null;
          },
          createMany: async (inputs) => {
            for (const input of inputs) {
              await ctx.transactions.create(input);
            }
          },
          create: async (input) => {
            const record: TransactionEntryRecord  = { 
              ...input, 
              id: 'tx-' + Math.random(), 
              status: 'SUCCESS', 
              createdAt: new Date(),
              transferId: input.transferId ?? null,
              description: input.description ?? null,
              idempotencyKey: input.idempotencyKey ?? null
            };
            this.transactionsDb.set(record.id, record);
            return record;
          }
        },
        transfers: {
          findBySourceAndIdempotencyKey: async (sourceAccountId, idempotencyKey) => {
            for (const transfer of this.transfersDb.values()) {
              if (transfer.sourceAccountId === sourceAccountId && transfer.idempotencyKey === idempotencyKey) {
                return transfer;
              }
            }
            return null;
          },
          create: async (input) => {
            const record: TransferRecord = {
              ...input, 
              id: 'tf' + Math.random(),
              status: 'COMPLETED',
              createdAt: new Date(),
              description: input.description ?? null
            };
            this.transfersDb.set(record.id, record);
            return record;
          }
        },
        audit: {
          record: async (entry) => {
            pendingAudit.push(entry);
          }
        }
      }

      const result = await work(ctx);
      this.auditDb.push(...pendingAudit);
      return result;
    }
}
