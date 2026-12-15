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
        },
        transactions: {
          findByAccountAndIdempotencyKey: async (accountId, idempotencyKey) => {
            for (const tx of this.transactionsDb.values()) {
              if (tx.accountId === accountId && tx.idempotencyKey === idempotencyKey) return tx;
            }
            return null;
          },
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
        },
        ledger: {
          recordCash: async ({ entry, audit }) => {
            const acc = this.accountsDb.get(entry.accountId);
            if (!acc) throw new Error('account not found');
            acc.currentBalance = entry.balanceAfter;
            const record: TransactionEntryRecord = {
              ...entry,
              id: 'tx-' + Math.random(),
              status: 'SUCCESS',
              createdAt: new Date(),
              transferId: null,
              description: entry.description ?? null,
              idempotencyKey: entry.idempotencyKey ?? null,
            };
            this.transactionsDb.set(record.id, record);
            pendingAudit.push({ ...audit, outcome: 'SUCCEEDED', referenceId: record.id });
            return record;
          },
          recordTransfer: async ({ transfer, sourceBalanceAfter, destinationBalanceAfter, audit }) => {
            const source = this.accountsDb.get(transfer.sourceAccountId);
            const destination = this.accountsDb.get(transfer.destinationAccountId);
            if (!source || !destination) throw new Error('account not found');
            source.currentBalance = sourceBalanceAfter;
            destination.currentBalance = destinationBalanceAfter;
            const record: TransferRecord = {
              ...transfer,
              id: 'tf' + Math.random(),
              status: 'COMPLETED',
              createdAt: new Date(),
              description: transfer.description ?? null,
            };
            this.transfersDb.set(record.id, record);
            const legs = [
              [source.id, 'DEBIT', 'TRANSFER_OUT', sourceBalanceAfter],
              [destination.id, 'CREDIT', 'TRANSFER_IN', destinationBalanceAfter],
            ] as const;
            for (const [accountId, transactionType, referenceType, balanceAfter] of legs) {
              const id = 'tx-' + Math.random();
              this.transactionsDb.set(id, {
                id, accountId, transferId: record.id, transactionType, referenceType,
                amount: transfer.amount, balanceAfter, status: 'SUCCESS',
                description: record.description, idempotencyKey: null, createdAt: new Date(),
              });
            }
            pendingAudit.push({ ...audit, outcome: 'SUCCEEDED', referenceId: record.id });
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
