export const TRANSACTION_QUERY = Symbol('TRANSACTION_QUERY');

export interface TransactionFilter {
  accountId: string;
  type?: 'CREDIT' | 'DEBIT';
  from?: Date;
  to?: Date;
  page: number;
  limit: number;
  /** Phân trang con trỏ: lấy các giao dịch xếp SAU giao dịch này (bỏ qua page, không đếm tổng). */
  afterId?: string;
}

export interface TransactionItemDto {
  id: string;
  accountId: string;
  transferId: string | null;
  transactionType: string;
  referenceType: string;
  amount: string;
  balanceAfter: string;
  status: string;
  description: string | null;
  createdAt: string;
}

export interface PaginatedTransactionsResult {
  items: TransactionItemDto[];
  /** null khi phân trang con trỏ: không chạy COUNT(*). */
  total: number | null;
  /** id giao dịch cuối trang nếu còn trang sau, không thì null. */
  nextId: string | null;
}

export interface TransactionQueryPort {
  findAccountOwner(accountId: string): Promise<string | null>;
  /** null khi afterId không phải giao dịch của tài khoản này. */
  findTransactions(filter: TransactionFilter): Promise<PaginatedTransactionsResult | null>;
}
