import { AuditEntryInput } from "./audit-log.port";

/** Nhật ký cho lần ghi thành công: outcome và referenceId do ledger điền. */
export type SucceededAuditInput = Omit<AuditEntryInput, "outcome" | "referenceId" | "errorCode">;

export const UNIT_OF_WORK = Symbol("UNIT_OF_WORK");

export type TransactionType = "CREDIT" | "DEBIT";

export type TransactionReferenceType =
  | "OPENING_DEPOSIT"
  | "CASH_DEPOSIT"
  | "CASH_WITHDRAWAL"
  | "TRANSFER_IN"
  | "TRANSFER_OUT";

export interface AccountSnapshot {
  id: string;
  userId: string;
  currentBalance: string;
  status: "ACTIVE" | "CLOSED";
  accountNumber?: string;
}

export interface CreateTransactionEntryInput {
  accountId: string;
  transferId?: string | null;
  transactionType: TransactionType;
  referenceType: TransactionReferenceType;
  amount: string;
  balanceAfter: string;
  description?: string | null;
  idempotencyKey?: string | null;
}

export interface TransactionEntryRecord {
  id: string;
  accountId: string;
  transferId: string | null;
  transactionType: TransactionType;
  referenceType: TransactionReferenceType;
  amount: string;
  balanceAfter: string;
  status: string;
  description: string | null;
  idempotencyKey?: string | null;
  createdAt: Date;
}

/** Kết quả nạp/rút: isReplay = true khi trả lại giao dịch cũ cùng Idempotency-Key. */
export interface CashTransactionResult {
  transaction: TransactionEntryRecord;
  isReplay: boolean;
}

export interface CreateTransferInput {
  sourceAccountId: string;
  destinationAccountId: string;
  initiatedByUserId: string;
  amount: string;
  description?: string | null;
  idempotencyKey: string;
}

export interface TransferRecord {
  id: string;
  sourceAccountId: string;
  destinationAccountId: string;
  initiatedByUserId: string;
  amount: string;
  description: string | null;
  idempotencyKey: string;
  status: string;
  createdAt: Date;
}

export interface TransferExecutionResult {
  transfer: TransferRecord;
  isReplay: boolean;
}

export interface MoneyMovementTransactionContext {
  accounts: {
    lockForUpdate(accountId: string): Promise<AccountSnapshot | null>;
    findByAccountNumber(accountNumber: string): Promise<AccountSnapshot | null>;
    /**
     * Khoa 2 tai khoan trong 1 cau lenh, theo thu tu id tang dan (chong deadlock).
     * Tra ve theo dung thu tu tham so; phan tu null neu khong tim thay.
     */
    lockPairForUpdate(
      firstId: string,
      secondId: string,
    ): Promise<[AccountSnapshot | null, AccountSnapshot | null]>;
  };

  transactions: {
    findByAccountAndIdempotencyKey(
      accountId: string,
      idempotencyKey: string,
    ): Promise<TransactionEntryRecord | null>;
  };

  transfers: {
    findBySourceAndIdempotencyKey(
      sourceAccountId: string,
      idempotencyKey: string,
    ): Promise<TransferRecord | null>;
  };

  /**
   * Ghi tiền thành công: số dư, sổ cái và nhật ký (outcome SUCCEEDED) trong 1 câu SQL.
   * Gọi sau khi đã khoá tài khoản. Một câu thay cho 3–5 câu: khoá được giữ ngắn hơn.
   */
  ledger: {
    /** Nạp/rút: số dư mới = entry.balanceAfter. */
    recordCash(input: { entry: CreateTransactionEntryInput; audit: SucceededAuditInput }): Promise<TransactionEntryRecord>;
    /** Chuyển tiền: 2 số dư, lệnh chuyển, 2 dòng sổ cái (DEBIT nguồn, CREDIT đích). */
    recordTransfer(input: {
      transfer: CreateTransferInput;
      sourceBalanceAfter: string;
      destinationBalanceAfter: string;
      audit: SucceededAuditInput;
    }): Promise<TransferRecord>;
  };

  /** Ghi nhật ký trong cùng transaction: tiền đổi thì chắc chắn có dòng nhật ký, và ngược lại. */
  audit: {
    record(entry: AuditEntryInput): Promise<void>;
  };
}

export interface UnitOfWorkPort {
  execute<T>(
    work: (ctx: MoneyMovementTransactionContext) => Promise<T>,
  ): Promise<T>;
}
