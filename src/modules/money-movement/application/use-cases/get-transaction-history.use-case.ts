import {
  TransactionQueryPort,
  TransactionItemDto
} from '../ports/transaction-query.port';
import { AccountNotFoundError, InvalidCursorError } from '../../domain/errors';

export interface GetTransactionHistoryCommand {
  accountId: string;
  userId: string;
  page: number;
  limit: number;
  type?: 'CREDIT' | 'DEBIT';
  from?: Date;
  to?: Date;
  /** Có cursor → phân trang con trỏ: bỏ qua page, không đếm tổng. */
  cursor?: string;
}

export interface GetTransactionHistoryResult {
  items: TransactionItemDto[];
  /** null khi phân trang con trỏ. */
  total: number | null;
  page: number | null;
  limit: number;
  /** Truyền vào `cursor` để lấy trang sau. null = hết. */
  nextCursor: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Con trỏ = id giao dịch cuối trang, mã hoá base64url để client coi là chuỗi mờ. */
export function encodeCursor(transactionId: string): string {
  return Buffer.from(transactionId, 'utf8').toString('base64url');
}

export function decodeCursor(cursor: string): string {
  const id = Buffer.from(cursor, 'base64url').toString('utf8');
  if (!UUID.test(id)) throw new InvalidCursorError();
  return id;
}

export class GetTransactionHistoryUseCase {
  constructor(
    private readonly queryPort: TransactionQueryPort,
  ) {}

  async execute(command: GetTransactionHistoryCommand): Promise<GetTransactionHistoryResult> {
    const afterId = command.cursor === undefined ? undefined : decodeCursor(command.cursor);
    const ownerUserId = await this.queryPort.findAccountOwner(command.accountId);
    if (!ownerUserId || ownerUserId !== command.userId) {
      throw new AccountNotFoundError('Account not found');
    }

    const result = await this.queryPort.findTransactions({
      accountId: command.accountId,
      type: command.type,
      from: command.from,
      to: command.to,
      page: command.page,
      limit: command.limit,
      afterId,
    });
    if (!result) throw new InvalidCursorError();

    return {
      items: result.items,
      total: result.total,
      page: afterId ? null : command.page,
      limit: command.limit,
      nextCursor: result.nextId ? encodeCursor(result.nextId) : null,
    };
  }
}
