import { describe, beforeEach, it, expect, jest } from '@jest/globals';
import { GetTransactionHistoryUseCase } from '@src/modules/money-movement/application/use-cases/get-transaction-history.use-case';
import { TransactionQueryPort } from '@src/modules/money-movement/application/ports/transaction-query.port';
import { AccountNotFoundError, InvalidCursorError } from '@src/modules/money-movement/domain/errors';
import { decodeCursor, encodeCursor } from '@src/modules/money-movement/application/use-cases/get-transaction-history.use-case';

describe('GetTransactionHistoryUseCase (Unit Tests)', () => {
  let queryPort: jest.Mocked<TransactionQueryPort>;
  let useCase: GetTransactionHistoryUseCase;

  beforeEach(() => {
    queryPort = {
      findAccountOwner: jest.fn(),
      findTransactions: jest.fn(),
    };
    useCase = new GetTransactionHistoryUseCase(queryPort);
  });

  it('lấy lịch sử giao dịch thành công khi user sở hữu tài khoản', async () => {
    queryPort.findAccountOwner.mockResolvedValue('USER_1');
    queryPort.findTransactions.mockResolvedValue({
      items: [
        {
          id: 'tx-1',
          accountId: 'ACC_1',
          transferId: null,
          transactionType: 'CREDIT',
          referenceType: 'CASH_DEPOSIT',
          amount: '100000',
          balanceAfter: '100000',
          status: 'SUCCESS',
          description: 'Initial deposit',
          createdAt: new Date().toISOString(),
        },
      ],
      total: 1,
      nextId: null,
    });

    const result = await useCase.execute({
      accountId: 'ACC_1',
      userId: 'USER_1',
      page: 1,
      limit: 10,
    });

    expect(result.items).toHaveLength(1);
    expect(result.total).toBe(1);
    expect(result.page).toBe(1);
    expect(result.limit).toBe(10);
    expect(queryPort.findTransactions).toHaveBeenCalledWith({
      accountId: 'ACC_1',
      type: undefined,
      from: undefined,
      to: undefined,
      page: 1,
      limit: 10,
    });
  });

  it('truyền đầy đủ các bộ lọc (filter type, from, to) xuống port', async () => {
    queryPort.findAccountOwner.mockResolvedValue('USER_1');
    queryPort.findTransactions.mockResolvedValue({ items: [], total: 0, nextId: null });

    const fromDate = new Date('2026-01-01');
    const toDate = new Date('2026-01-31');

    await useCase.execute({
      accountId: 'ACC_1',
      userId: 'USER_1',
      page: 2,
      limit: 20,
      type: 'DEBIT',
      from: fromDate,
      to: toDate,
    });

    expect(queryPort.findTransactions).toHaveBeenCalledWith({
      accountId: 'ACC_1',
      type: 'DEBIT',
      from: fromDate,
      to: toDate,
      page: 2,
      limit: 20,
    });
  });

  it('ném AccountNotFoundError khi tài khoản không tồn tại', async () => {
    queryPort.findAccountOwner.mockResolvedValue(null);

    await expect(
      useCase.execute({
        accountId: 'NON_EXISTENT_ACC',
        userId: 'USER_1',
        page: 1,
        limit: 10,
      }),
    ).rejects.toThrow(AccountNotFoundError);
    expect(queryPort.findTransactions).not.toHaveBeenCalled();
  });

  it('ném AccountNotFoundError khi user không phải chủ sở hữu tài khoản (ownership check)', async () => {
    queryPort.findAccountOwner.mockResolvedValue('USER_1');

    await expect(
      useCase.execute({
        accountId: 'ACC_1',
        userId: 'ATTACKER_USER',
        page: 1,
        limit: 10,
      }),
    ).rejects.toThrow(AccountNotFoundError);
    expect(queryPort.findTransactions).not.toHaveBeenCalled();
  });

  describe('phân trang con trỏ', () => {
    const txId = '1c4f3db0-7bac-4d2e-bfd6-3d6968f042a8';
    const nextId = '9a1e7c2d-0b3f-4e5a-8c6d-7f8091a2b3c4';

    it('mã hoá rồi giải mã ra đúng id', () => {
      expect(decodeCursor(encodeCursor(txId))).toBe(txId);
      expect(encodeCursor(txId)).toMatch(/^[A-Za-z0-9_-]+$/);
    });

    it('trang đầu (không cursor) trả nextCursor khi còn trang sau', async () => {
      queryPort.findAccountOwner.mockResolvedValue('USER_1');
      queryPort.findTransactions.mockResolvedValue({ items: [], total: 30, nextId });
      const result = await useCase.execute({ accountId: 'ACC_1', userId: 'USER_1', page: 1, limit: 20 });
      expect(result).toEqual(expect.objectContaining({ page: 1, total: 30, nextCursor: encodeCursor(nextId) }));
    });

    it('có cursor: truyền afterId xuống port, page và total là null', async () => {
      queryPort.findAccountOwner.mockResolvedValue('USER_1');
      queryPort.findTransactions.mockResolvedValue({ items: [], total: null, nextId: null });
      const result = await useCase.execute({ accountId: 'ACC_1', userId: 'USER_1', page: 1, limit: 20, cursor: encodeCursor(txId) });
      expect(queryPort.findTransactions).toHaveBeenCalledWith(expect.objectContaining({ afterId: txId }));
      expect(result).toEqual(expect.objectContaining({ page: null, total: null, nextCursor: null }));
    });

    it('cursor sai định dạng → INVALID_CURSOR, không truy vấn DB', async () => {
      await expect(
        useCase.execute({ accountId: 'ACC_1', userId: 'USER_1', page: 1, limit: 20, cursor: 'bm90LWEtdXVpZA' }),
      ).rejects.toThrow(InvalidCursorError);
      expect(queryPort.findAccountOwner).not.toHaveBeenCalled();
    });

    it('cursor không thuộc tài khoản (port trả null) → INVALID_CURSOR', async () => {
      queryPort.findAccountOwner.mockResolvedValue('USER_1');
      queryPort.findTransactions.mockResolvedValue(null);
      await expect(
        useCase.execute({ accountId: 'ACC_1', userId: 'USER_1', page: 1, limit: 20, cursor: encodeCursor(txId) }),
      ).rejects.toThrow(InvalidCursorError);
    });
  });
});
