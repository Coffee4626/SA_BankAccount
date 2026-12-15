import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import { config as loadEnv } from 'dotenv';
import { describe, beforeAll, afterAll, it, expect, jest } from '@jest/globals';

import type { LoggerService } from '@src/common/observability/logger.service';
import { PrismaService } from '@src/infrastructure/prisma/prisma.service';
import { PrismaUnitOfWork } from '@src/modules/money-movement/infrastructure/persistence/prisma-unit-of-work';
import { PrismaAuditLog } from '@src/modules/money-movement/infrastructure/persistence/prisma-audit-log';
import { WithdrawMoneyUseCase } from '@src/modules/money-movement/application/use-cases/withdraw-money.use-case';
import { TransferMoneyUseCase } from '@src/modules/money-movement/application/use-cases/transfer-money.use-case';
import { InsufficientFundsError } from '@src/modules/money-movement/domain/errors';

loadEnv({ quiet: true });

describe('Nhật ký kiểm toán (Real Postgres)', () => {
  let prisma: PrismaService;
  let withdraw: WithdrawMoneyUseCase;
  let transfer: TransferMoneyUseCase;
  const userIds: string[] = [];
  const meta = { ip: '198.51.100.9', userAgent: 'integration', requestId: randomUUID() };

  beforeAll(async () => {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl || !decodeURIComponent(new URL(databaseUrl).pathname.slice(1)).endsWith('_test')) {
      throw new Error('Integration tests require a dedicated *_test database');
    }
    const config = { getOrThrow: (key: string) => (key === 'database.poolMax' ? 5 : databaseUrl) } as unknown as ConfigService;
    const logger = { log: jest.fn(), error: jest.fn() } as unknown as LoggerService;
    prisma = new PrismaService(config, logger);
    await prisma.$connect();
    const uow = new PrismaUnitOfWork(prisma);
    const auditLog = new PrismaAuditLog(prisma, logger);
    withdraw = new WithdrawMoneyUseCase(uow, auditLog);
    transfer = new TransferMoneyUseCase(uow, auditLog);
  });

  afterAll(async () => {
    const accounts = await prisma.bankAccount.findMany({ where: { userId: { in: userIds } }, select: { id: true } });
    const ids = accounts.map((a) => a.id);
    await prisma.financialTransaction.deleteMany({ where: { accountId: { in: ids } } });
    await prisma.transfer.deleteMany({ where: { sourceAccountId: { in: ids } } });
    await prisma.bankAccount.deleteMany({ where: { id: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  const createAccount = async (balance: string) => {
    const user = await prisma.user.create({
      data: { email: `audit-${randomUUID()}@bank.test`, fullName: 'Audit Test', passwordHash: 'x' },
    });
    userIds.push(user.id);
    const accountNumber = `AU${Date.now().toString().slice(-10)}${Math.floor(Math.random() * 900 + 100)}`;
    return prisma.bankAccount.create({
      data: { userId: user.id, accountNumber, accountName: 'Audit', accountType: 'PAYMENT', currentBalance: balance },
    });
  };

  it('rút thành công ghi 1 dòng SUCCEEDED; rút quá số dư ghi 1 dòng REJECTED và không đổi số dư', async () => {
    const account = await createAccount('10000');
    const ok = await withdraw.execute({ accountId: account.id, userId: account.userId, amount: '4000', meta });
    await expect(
      withdraw.execute({ accountId: account.id, userId: account.userId, amount: '999999', meta }),
    ).rejects.toThrow(InsufficientFundsError);

    const rows = await prisma.auditLog.findMany({ where: { accountId: account.id }, orderBy: { id: 'asc' } });
    expect(rows.map((r) => [r.action, r.outcome, r.errorCode])).toEqual([
      ['CASH_WITHDRAWAL', 'SUCCEEDED', null],
      ['CASH_WITHDRAWAL', 'REJECTED', 'INSUFFICIENT_FUNDS'],
    ]);
    expect(rows[0].referenceId).toBe(ok.transaction.id);
    expect(rows[0].amount?.toString()).toBe('4000');
    expect(rows[0]).toEqual(expect.objectContaining({ ip: meta.ip, userAgent: meta.userAgent, requestId: meta.requestId }));
    const after = await prisma.bankAccount.findUniqueOrThrow({ where: { id: account.id } });
    expect(after.currentBalance.toString()).toBe('6000');
  });

  it('chuyển tiền: mỗi lệnh thành công có đúng 1 dòng nhật ký trỏ về lệnh chuyển', async () => {
    const source = await createAccount('50000');
    const destination = await createAccount('0');
    const results = await Promise.all(
      [1, 2, 3].map((i) => transfer.execute({
        sourceAccountId: source.id, destinationAccountNumber: destination.accountNumber,
        initiatedByUserId: source.userId, amount: '1000', idempotencyKey: `audit-transfer-${i}-${randomUUID()}`, meta,
      })),
    );

    const rows = await prisma.auditLog.findMany({ where: { accountId: source.id, action: 'TRANSFER' } });
    expect(rows).toHaveLength(3);
    expect(new Set(rows.map((r) => r.referenceId))).toEqual(new Set(results.map((r) => r.transfer.id)));
    expect(rows.every((r) => r.counterparty === destination.accountNumber && r.outcome === 'SUCCEEDED')).toBe(true);
  });

  it('nhật ký chỉ thêm: UPDATE và DELETE bị DB từ chối', async () => {
    const account = await createAccount('1000');
    await withdraw.execute({ accountId: account.id, userId: account.userId, amount: '1', meta });
    const row = await prisma.auditLog.findFirstOrThrow({ where: { accountId: account.id } });

    await expect(prisma.auditLog.update({ where: { id: row.id }, data: { amount: '999' } })).rejects.toThrow(/append-only/);
    await expect(prisma.auditLog.delete({ where: { id: row.id } })).rejects.toThrow(/append-only/);
    const still = await prisma.auditLog.findUniqueOrThrow({ where: { id: row.id } });
    expect(still.amount?.toString()).toBe('1');
  });

  it('ghi 1 câu SQL đủ cả: số dư, updated_at, 2 dòng sổ cái, lệnh chuyển, nhật ký', async () => {
    const source = await createAccount('9000');
    const destination = await createAccount('1000');
    // Đặt mốc cũ: tạo tài khoản và chuyển tiền có thể rơi vào cùng 1 ms.
    const before = await prisma.bankAccount.update({ where: { id: source.id }, data: { updatedAt: new Date('2020-01-01T00:00:00Z') } });

    const { transfer: record } = await transfer.execute({
      sourceAccountId: source.id, destinationAccountNumber: destination.accountNumber,
      initiatedByUserId: source.userId, amount: '2500', description: 'cte check',
      idempotencyKey: `audit-cte-${randomUUID()}`, meta,
    });

    const [src, dst] = await Promise.all([
      prisma.bankAccount.findUniqueOrThrow({ where: { id: source.id } }),
      prisma.bankAccount.findUniqueOrThrow({ where: { id: destination.id } }),
    ]);
    expect([src.currentBalance.toString(), dst.currentBalance.toString()]).toEqual(['6500', '3500']);
    expect(src.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
    expect(record).toEqual(expect.objectContaining({ amount: '2500', description: 'cte check', status: 'COMPLETED' }));

    const entries = await prisma.financialTransaction.findMany({ where: { transferId: record.id }, orderBy: { transactionType: 'asc' } });
    expect(entries.map((e) => [e.accountId, e.transactionType, e.referenceType, e.balanceAfter.toString(), e.description])).toEqual([
      [destination.id, 'CREDIT', 'TRANSFER_IN', '3500', 'cte check'],
      [source.id, 'DEBIT', 'TRANSFER_OUT', '6500', 'cte check'],
    ]);
    const audit = await prisma.auditLog.findMany({ where: { referenceId: record.id } });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toEqual(expect.objectContaining({ outcome: 'SUCCEEDED', counterparty: destination.accountNumber, ip: meta.ip }));
  });
});
