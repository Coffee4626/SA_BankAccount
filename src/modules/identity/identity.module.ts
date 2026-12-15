// src/modules/identity/identity.module.ts
import { Module } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import securityConfig from "@src/common/config/security.config";
import { jwtConfig } from "@src/common/config";
import { TOKEN_SERVICE, type TokenServicePort } from "@src/common/security/ports";
import { AuthController } from "./presentation/http/auth.controller";
import { RegisterUserUseCase } from "./application/use-cases/register-user.use-case";
import { LoginUseCase } from "./application/use-cases/login.use-case";
import { USER_REPOSITORY, type UserRepositoryPort } from "./application/ports/user.repository.port";
import { LOGIN_ATTEMPTS, type LoginAttemptsPort } from "./application/ports/login-attempts.port";
import { CounterLoginAttempts } from "./infrastructure/security/in-memory-login-attempts";
import { AUTH_RATE_COUNTER, AuthRateLimitGuard } from "./presentation/http/auth-rate-limit.guard";
import { PASSWORD_HASHER, type PasswordHasherPort } from "./application/ports/password-hasher.port";
import { PrismaUserRepository } from "./infrastructure/persistence/prisma-user.repository";
import { BcryptPasswordHasher } from "./infrastructure/security/bcrypt-password-hasher";
import { JwtTokenService } from "./infrastructure/security/jwt-token.service";
import { InMemoryRevokedSessions } from "./infrastructure/security/in-memory-revoked-sessions";
import { BroadcastRevokedSessions } from "./infrastructure/security/broadcast-revoked-sessions";
import { REDIS_CLIENT, type RedisClient } from "@src/infrastructure/redis";
import { LoggerService } from "@src/common/observability";
import { MemoryWindowCounter, RedisWindowCounter, type WindowCounter } from "@src/common/security/rate-limit";
import { PrismaSessionRepository } from "./infrastructure/persistence/prisma-session.repository";
import { SESSION_REPOSITORY, type SessionRepositoryPort } from "./application/ports/session.repository.port";
import { REVOKED_SESSIONS } from "./application/ports/revoked-sessions.port";
import type { RevokedSessionsPort } from "./application/ports/revoked-sessions.port";
import { SessionIssuer } from "./application/use-cases/session-issuer";
import { RefreshSessionUseCase } from "./application/use-cases/refresh-session.use-case";
import { LogoutUseCase } from "./application/use-cases/logout.use-case";

/** Có Redis thì đếm chung mọi tiến trình, không thì đếm trong bộ nhớ tiến trình này. */
function windowCounter(redis: RedisClient, prefix: string, windowMs: number, logger: LoggerService): WindowCounter {
  return redis
    ? new RedisWindowCounter(redis, prefix, windowMs, logRedisError(logger))
    : new MemoryWindowCounter(windowMs);
}

function logRedisError(logger: LoggerService) {
  return (error: unknown) =>
    logger.error(`Redis unavailable: ${error instanceof Error ? error.message : String(error)}`, undefined, "IdentityModule");
}

@Module({
  // PrismaModule la @Global() nen khong can import lai o day.
  controllers: [AuthController],
  providers: [
    {
      provide: RegisterUserUseCase,
      useFactory: (repository: UserRepositoryPort, hasher: PasswordHasherPort) =>
        new RegisterUserUseCase(repository, hasher),
      inject: [USER_REPOSITORY, PASSWORD_HASHER],
    },
    {
      provide: LoginUseCase,
      useFactory: async (
        repository: UserRepositoryPort,
        hasher: PasswordHasherPort,
        issuer: SessionIssuer,
        attempts: LoginAttemptsPort,
      ) => {
        const useCase = new LoginUseCase(repository, hasher, issuer, attempts);
        await useCase.prepareDummyHash();
        return useCase;
      },
      inject: [USER_REPOSITORY, PASSWORD_HASHER, SessionIssuer, LOGIN_ATTEMPTS],
    },
    {
      provide: SessionIssuer,
      useFactory: (sessions: SessionRepositoryPort, tokens: TokenServicePort, config: ConfigType<typeof jwtConfig>) =>
        new SessionIssuer(sessions, tokens, config.refreshTtlDays),
      inject: [SESSION_REPOSITORY, TOKEN_SERVICE, jwtConfig.KEY],
    },
    {
      provide: RefreshSessionUseCase,
      useFactory: (issuer: SessionIssuer, sessions: SessionRepositoryPort, revoked: RevokedSessionsPort) =>
        new RefreshSessionUseCase(issuer, sessions, revoked),
      inject: [SessionIssuer, SESSION_REPOSITORY, REVOKED_SESSIONS],
    },
    {
      provide: LogoutUseCase,
      useFactory: (sessions: SessionRepositoryPort, revoked: RevokedSessionsPort) =>
        new LogoutUseCase(sessions, revoked),
      inject: [SESSION_REPOSITORY, REVOKED_SESSIONS],
    },
    { provide: SESSION_REPOSITORY, useClass: PrismaSessionRepository },
    {
      // Nạp lại các phiên bị thu hồi trong khoảng JWT_ACCESS_TTL vừa qua: khởi động lại
      // tiến trình không làm access token của phiên đã đăng xuất dùng lại được.
      // Có Redis: subscribe trước khi nạp, để phiên thu hồi ở tiến trình khác không bị lọt.
      provide: REVOKED_SESSIONS,
      useFactory: async (
        sessions: SessionRepositoryPort,
        config: ConfigType<typeof jwtConfig>,
        redis: RedisClient,
        logger: LoggerService,
      ): Promise<RevokedSessionsPort> => {
        const ttlMs = config.accessTtlSeconds * 1000;
        const local = new InMemoryRevokedSessions(ttlMs);
        const revoked = redis
          ? await BroadcastRevokedSessions.create(local, redis, logRedisError(logger))
          : local;
        for (const id of await sessions.findRevokedSince(new Date(Date.now() - ttlMs))) local.add(id);
        return revoked;
      },
      inject: [SESSION_REPOSITORY, jwtConfig.KEY, REDIS_CLIENT, LoggerService],
    },
    { provide: USER_REPOSITORY, useClass: PrismaUserRepository },
    { provide: PASSWORD_HASHER, useClass: BcryptPasswordHasher },
    {
      provide: LOGIN_ATTEMPTS,
      useFactory: (config: ConfigType<typeof securityConfig>, redis: RedisClient, logger: LoggerService) =>
        new CounterLoginAttempts(
          config,
          windowCounter(redis, "bank:login-fail:", config.loginLockSeconds * 1000, logger),
        ),
      inject: [securityConfig.KEY, REDIS_CLIENT, LoggerService],
    },
    {
      provide: AUTH_RATE_COUNTER,
      useFactory: (redis: RedisClient, logger: LoggerService) =>
        windowCounter(redis, "bank:rl:auth:", 60_000, logger),
      inject: [REDIS_CLIENT, LoggerService],
    },
    AuthRateLimitGuard,
    JwtTokenService,
    { provide: TOKEN_SERVICE, useExisting: JwtTokenService },
  ],
  // export TOKEN_SERVICE de AccessTokenGuard (dang ky global o app.module.ts) inject duoc
  exports: [TOKEN_SERVICE],
})
export class IdentityModule {}
