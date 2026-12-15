import { Module } from "@nestjs/common";
import { PrismaModule } from "@src/infrastructure/prisma/prisma.module";
import { TransactionController } from "./presentation/http/transactions.controller";
import { TransfersController } from "./presentation/http/transfers.controller";
import { DepositMoneyUseCase } from "./application/use-cases/deposit-money.use-case";
import { WithdrawMoneyUseCase } from "./application/use-cases/withdraw-money.use-case";
import { TransferMoneyUseCase } from "./application/use-cases/transfer-money.use-case";
import { GetTransactionHistoryUseCase } from "./application/use-cases/get-transaction-history.use-case";
import { UNIT_OF_WORK, UnitOfWorkPort } from "./application/ports/unit-of-work.port";
import { TRANSACTION_QUERY, TransactionQueryPort } from "./application/ports/transaction-query.port";
import { PrismaUnitOfWork } from "./infrastructure/persistence/prisma-unit-of-work";
import { PrismaTransactionQuery } from "./infrastructure/persistence/prisma-transaction-query";
import { AUDIT_LOG, AuditLogPort } from "./application/ports/audit-log.port";
import { PrismaAuditLog } from "./infrastructure/persistence/prisma-audit-log";

@Module({
  imports: [PrismaModule],
  controllers: [
    TransactionController,
    TransfersController,
  ],
  providers: [
    {
      provide: UNIT_OF_WORK,
      useClass: PrismaUnitOfWork,
    },
    {
      provide: TRANSACTION_QUERY,
      useClass: PrismaTransactionQuery,
    },
    {
      provide: AUDIT_LOG,
      useClass: PrismaAuditLog,
    },
    {
      provide: DepositMoneyUseCase,
      useFactory: (uow: UnitOfWorkPort, audit: AuditLogPort) => new DepositMoneyUseCase(uow, audit),
      inject: [UNIT_OF_WORK, AUDIT_LOG],
    },
    {
      provide: WithdrawMoneyUseCase,
      useFactory: (uow: UnitOfWorkPort, audit: AuditLogPort) => new WithdrawMoneyUseCase(uow, audit),
      inject: [UNIT_OF_WORK, AUDIT_LOG],
    },
    {
      provide: TransferMoneyUseCase,
      useFactory: (uow: UnitOfWorkPort, audit: AuditLogPort) => new TransferMoneyUseCase(uow, audit),
      inject: [UNIT_OF_WORK, AUDIT_LOG],
    },
    {
      provide: GetTransactionHistoryUseCase,
      useFactory: (query: TransactionQueryPort) => new GetTransactionHistoryUseCase(query),
      inject: [TRANSACTION_QUERY],
    },
  ],
  exports: [],
})
export class MoneyMovementModule {}
