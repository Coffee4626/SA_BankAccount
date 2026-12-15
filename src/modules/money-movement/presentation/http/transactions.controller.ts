import { successResponse, errorResponse } from '@src/common/http/swagger/response.schemas';
import { transactionResponseSchema } from './dto/money-movement-response.schema';
import { 
  Body, 
  Controller, 
  Get, 
  HttpStatus, 
  Param, 
  Post, 
  Query,
  ParseUUIDPipe,
  Headers,
  Res,
  BadRequestException,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags, ApiParam, ApiHeader } from '@nestjs/swagger';
import { CursorPaginated, Paginated } from '../../../../common/http/interceptors/response-envelope.interceptor';
import { CurrentUser } from '../../../../common/security/decorators';
import { AccessTokenPayload } from '../../../../common/security/ports';
import { RequestMetadata } from '../../../../common/http/decorators';
import type { RequestMeta } from '../../../../common/audit';
import { CreateTransactionDto, TransactionTypeDto } from './dto/create-transaction.dto';
import { ListTransactionsQueryDto } from './dto/list-transactions-query.dto';
import { DepositMoneyUseCase } from '../../application/use-cases/deposit-money.use-case';
import { WithdrawMoneyUseCase } from '../../application/use-cases/withdraw-money.use-case';
import { GetTransactionHistoryUseCase } from '../../application/use-cases/get-transaction-history.use-case';

@ApiTags('Money Movement')
@ApiBearerAuth('access-token')
@ApiResponse(errorResponse(400, 'VALIDATION_ERROR: dữ liệu đầu vào không hợp lệ.'))
@ApiResponse(errorResponse(500, 'INTERNAL_ERROR: lỗi nội bộ hệ thống.'))
@ApiResponse(errorResponse(401, 'UNAUTHORIZED: thiếu hoặc không chấp nhận access token.'))
@Controller('accounts') 
export class TransactionController {
  constructor(
    private readonly depositMoneyUseCase: DepositMoneyUseCase,
    private readonly withdrawMoneyUseCase: WithdrawMoneyUseCase,
    private readonly getTransactionHistoryUseCase: GetTransactionHistoryUseCase,
  ) {}

  @ApiOperation({ summary: 'Create a deposit or withdrawal transaction (UC-05, UC-06)' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Tuỳ chọn, 16–128 ký tự. Gửi lại cùng key và cùng nội dung → 200 kèm giao dịch cũ, không nạp/rút lần hai. Cùng key, khác nội dung → 409 IDEMPOTENCY_KEY_REUSED.',
    schema: { type: 'string', minLength: 16, maxLength: 128, example: 'cash-20261211-0001' },
  })
  @ApiResponse(successResponse(201, 'Transaction executed successfully', transactionResponseSchema))
  @ApiResponse(successResponse(200, 'Replay of an existing transaction with the same Idempotency-Key and payload', transactionResponseSchema))
  @ApiResponse(errorResponse(400, 'VALIDATION_ERROR: Invalid amount or transaction type'))
  @ApiResponse(errorResponse(404, 'ACCOUNT_NOT_FOUND: Account not found or not owned by user'))
  @ApiResponse(errorResponse(409, 'INSUFFICIENT_FUNDS, ACCOUNT_NOT_ACTIVE hoặc IDEMPOTENCY_KEY_REUSED'))
  @ApiParam({ name: 'accountId', description: 'UUID of the bank account', format: 'uuid' })
  @Post(':accountId/transactions')
  async createTransaction(
    @Param('accountId', new ParseUUIDPipe({ version: '4' })) accountId: string,
    @Body() dto: CreateTransactionDto,
    @CurrentUser() user: AccessTokenPayload,
    @Headers('idempotency-key') rawKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
    @RequestMetadata() meta: RequestMeta,
  ) {
    const idempotencyKey = rawKey?.trim();
    if (rawKey !== undefined && (!idempotencyKey || idempotencyKey.length < 16 || idempotencyKey.length > 128)) {
      throw new BadRequestException('Idempotency-Key header must be between 16 and 128 characters');
    }
    const command = {
      accountId,
      userId: user.sub,
      amount: dto.amount,
      description: dto.description,
      idempotencyKey,
      meta,
    };
    const result = dto.type === TransactionTypeDto.CREDIT
      ? await this.depositMoneyUseCase.execute(command)
      : await this.withdrawMoneyUseCase.execute(command);
    res.status(result.isReplay ? HttpStatus.OK : HttpStatus.CREATED);
    return result.transaction;
  }

  @ApiOperation({ summary: 'Get paginated transaction history with filters (UC-06)' })
  @ApiParam({ name: 'accountId', description: 'UUID of the bank account', format: 'uuid' })
  @ApiResponse(successResponse(200, 'Paginated list of transactions (page or cursor)', transactionResponseSchema, 'cursor'))
  @ApiResponse(errorResponse(400, 'INVALID_CURSOR: cursor malformed or not from this account'))
  @ApiResponse(errorResponse(404, 'ACCOUNT_NOT_FOUND: Account not found or not owned by authenticated user'))
  @Get(':accountId/transactions')
  async getTransactions(
    @Param('accountId', new ParseUUIDPipe({ version: '4' })) accountId: string,
    @Query() query: ListTransactionsQueryDto,
    @CurrentUser() user: AccessTokenPayload,
  ) {
    const result = await this.getTransactionHistoryUseCase.execute({
      accountId,
      userId: user.sub,
      page: query.page ?? 1,
      limit: query.limit ?? 20,
      type: query.type,
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
      cursor: query.cursor,
    });

    if (result.page === null || result.total === null) {
      return new CursorPaginated(result.items, result.limit, result.nextCursor);
    }
    return new Paginated(result.items, result.page, result.limit, result.total, result.nextCursor);
  }
}
