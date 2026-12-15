import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@src/infrastructure/prisma';
import { 
  TransactionQueryPort, 
  TransactionFilter, 
  PaginatedTransactionsResult 
} from '../../application/ports/transaction-query.port';

@Injectable()
export class PrismaTransactionQuery implements TransactionQueryPort {
  constructor(private readonly prisma: PrismaService) {}

  async findAccountOwner(accountId: string): Promise<string | null> {
    const account = await this.prisma.bankAccount.findUnique({
      where: { id: accountId },
      select: { userId: true },
    });
    return account ? account.userId : null;
  }

  async findTransactions(filter: TransactionFilter): Promise<PaginatedTransactionsResult | null> {
    const whereClause: Prisma.FinancialTransactionWhereInput = {
      accountId: filter.accountId,
    };

    if (filter.type) {
      whereClause.transactionType = filter.type;
    }

    if (filter.from || filter.to) {
      whereClause.createdAt = {};
      if (filter.from) {
        whereClause.createdAt.gte = filter.from;
      }
      if (filter.to) {
        whereClause.createdAt.lte = filter.to;
      }
    }

    const orderBy: Prisma.FinancialTransactionOrderByWithRelationInput[] = [
      { createdAt: 'desc' },
      { id: 'desc' },
    ];
    // Lấy dư 1 dòng để biết còn trang sau không.
    const take = filter.limit + 1;

    let total: number | null = null;
    let rows;
    if (filter.afterId) {
      // Keyset: PostgreSQL đi thẳng theo index (account_id, created_at DESC, id DESC) từ vị trí
      // con trỏ, không đọc bỏ OFFSET dòng, không COUNT(*). So sánh created_at trong DB nên
      // không mất độ chính xác micro giây.
      const [cursorRow, records] = await Promise.all([
        this.prisma.financialTransaction.findFirst({
          where: { id: filter.afterId, accountId: filter.accountId },
          select: { id: true },
        }),
        this.prisma.financialTransaction.findMany({
          where: whereClause,
          orderBy,
          cursor: { id: filter.afterId },
          skip: 1,
          take,
        }),
      ]);
      if (!cursorRow) return null;
      rows = records;
    } else {
      [total, rows] = await Promise.all([
        this.prisma.financialTransaction.count({ where: whereClause }),
        this.prisma.financialTransaction.findMany({
          where: whereClause,
          orderBy,
          skip: (filter.page - 1) * filter.limit,
          take,
        }),
      ]);
    }
    const hasMore = rows.length > filter.limit;
    const records = hasMore ? rows.slice(0, filter.limit) : rows;

    return {
      total,
      nextId: hasMore ? records[records.length - 1].id : null,
      items: records.map((r) => ({
        id: r.id,
        accountId: r.accountId,
        transferId: r.transferId,
        transactionType: r.transactionType,
        referenceType: r.referenceType,
        amount: r.amount.toString(),
        balanceAfter: r.balanceAfter.toString(),
        status: r.status,
        description: r.description,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }
}
