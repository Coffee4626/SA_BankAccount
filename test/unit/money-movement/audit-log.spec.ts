import { describe, beforeEach, it, expect } from '@jest/globals';
import { FakeUnitOfWork } from '../../helpers/fakes/fake-unit-of-work';
import { DepositMoneyUseCase } from '@src/modules/money-movement/application/use-cases/deposit-money.use-case';
import { WithdrawMoneyUseCase } from '@src/modules/money-movement/application/use-cases/withdraw-money.use-case';
import { TransferMoneyUseCase } from '@src/modules/money-movement/application/use-cases/transfer-money.use-case';
import { AuditEntryInput, AuditLogPort } from '@src/modules/money-movement/application/ports/audit-log.port';
import { InsufficientFundsError } from '@src/modules/money-movement/domain/errors';

class FakeAuditLog implements AuditLogPort {
  entries: AuditEntryInput[] = [];
  async record(entry: AuditEntryInput): Promise<void> {
    this.entries.push(entry);
  }
}

const meta = { ip: '10.0.0.7', userAgent: 'jest', requestId: 'req-1' };

describe('Nhật ký kiểm toán giao dịch tiền (Unit)', () => {
  let uow: FakeUnitOfWork;
  let auditLog: FakeAuditLog;

  beforeEach(() => {
    uow = new FakeUnitOfWork();
    auditLog = new FakeAuditLog();
    uow.accountsDb.set('ACC_A', { id: 'ACC_A', userId: 'U1', accountNumber: 'NUM_A', currentBalance: '100000', status: 'ACTIVE' });
    uow.accountsDb.set('ACC_B', { id: 'ACC_B', userId: 'U2', accountNumber: 'NUM_B', currentBalance: '0', status: 'ACTIVE' });
  });

  it('nạp thành công: ghi SUCCEEDED trong transaction, kèm id giao dịch và IP', async () => {
    const useCase = new DepositMoneyUseCase(uow, auditLog);
    const { transaction } = await useCase.execute({ accountId: 'ACC_A', userId: 'U1', amount: '5000', meta });

    expect(uow.auditDb).toEqual([
      expect.objectContaining({
        action: 'CASH_DEPOSIT', outcome: 'SUCCEEDED', userId: 'U1', accountId: 'ACC_A',
        amount: '5000', referenceId: transaction.id, meta,
      }),
    ]);
    expect(auditLog.entries).toHaveLength(0);
  });

  it('rút quá số dư: không có dòng trong transaction, ghi REJECTED kèm mã lỗi', async () => {
    const useCase = new WithdrawMoneyUseCase(uow, auditLog);
    await expect(
      useCase.execute({ accountId: 'ACC_A', userId: 'U1', amount: '999999', meta }),
    ).rejects.toThrow(InsufficientFundsError);

    expect(uow.auditDb).toHaveLength(0);
    expect(auditLog.entries).toEqual([
      expect.objectContaining({
        action: 'CASH_WITHDRAWAL', outcome: 'REJECTED', errorCode: 'INSUFFICIENT_FUNDS',
        userId: 'U1', accountId: 'ACC_A', amount: '999999', meta,
      }),
    ]);
    expect(auditLog.entries[0].referenceId).toBeUndefined();
  });

  it('rút lại cùng Idempotency-Key: ghi REPLAYED trỏ về giao dịch cũ', async () => {
    const useCase = new WithdrawMoneyUseCase(uow, auditLog);
    const command = { accountId: 'ACC_A', userId: 'U1', amount: '1000', idempotencyKey: 'cash-key-0000000001' };
    const first = await useCase.execute(command);
    await useCase.execute(command);

    expect(uow.auditDb.map((e) => e.outcome)).toEqual(['SUCCEEDED', 'REPLAYED']);
    expect(uow.auditDb[1].referenceId).toBe(first.transaction.id);
  });

  it('chuyển tiền: ghi tài khoản nguồn, số tài khoản nhận và id lệnh chuyển', async () => {
    const useCase = new TransferMoneyUseCase(uow, auditLog);
    const { transfer } = await useCase.execute({
      sourceAccountId: 'ACC_A', destinationAccountNumber: 'NUM_B', initiatedByUserId: 'U1',
      amount: '2000', idempotencyKey: 'transfer-key-000001', meta,
    });

    expect(uow.auditDb).toEqual([
      expect.objectContaining({
        action: 'TRANSFER', outcome: 'SUCCEEDED', accountId: 'ACC_A', counterparty: 'NUM_B',
        referenceId: transfer.id, idempotencyKey: 'transfer-key-000001',
      }),
    ]);
  });

  it('chuyển tới tài khoản không tồn tại: REJECTED với ACCOUNT_NOT_FOUND', async () => {
    const useCase = new TransferMoneyUseCase(uow, auditLog);
    await expect(useCase.execute({
      sourceAccountId: 'ACC_A', destinationAccountNumber: 'NUM_X', initiatedByUserId: 'U1',
      amount: '2000', idempotencyKey: 'transfer-key-000002',
    })).rejects.toThrow();

    expect(auditLog.entries).toEqual([
      expect.objectContaining({ action: 'TRANSFER', outcome: 'REJECTED', errorCode: 'ACCOUNT_NOT_FOUND', counterparty: 'NUM_X' }),
    ]);
  });

  it('lỗi không phải lỗi nghiệp vụ: ghi INTERNAL_ERROR rồi ném lại lỗi gốc', async () => {
    const boom = new Error('db down');
    uow.execute = async () => { throw boom; };
    const useCase = new DepositMoneyUseCase(uow, auditLog);

    await expect(useCase.execute({ accountId: 'ACC_A', userId: 'U1', amount: '1' })).rejects.toBe(boom);
    expect(auditLog.entries[0]).toEqual(expect.objectContaining({ outcome: 'REJECTED', errorCode: 'INTERNAL_ERROR' }));
  });
});
