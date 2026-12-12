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
import { InMemoryLoginAttempts } from "./infrastructure/security/in-memory-login-attempts";
import { AuthRateLimitGuard } from "./presentation/http/auth-rate-limit.guard";
import { PASSWORD_HASHER, type PasswordHasherPort } from "./application/ports/password-hasher.port";
import { PrismaUserRepository } from "./infrastructure/persistence/prisma-user.repository";
import { BcryptPasswordHasher } from "./infrastructure/security/bcrypt-password-hasher";
import { JwtTokenService } from "./infrastructure/security/jwt-token.service";
import { InMemoryRevokedSessions } from "./infrastructure/security/in-memory-revoked-sessions";
import { PrismaSessionRepository } from "./infrastructure/persistence/prisma-session.repository";
import { SESSION_REPOSITORY, type SessionRepositoryPort } from "./application/ports/session.repository.port";
import { REVOKED_SESSIONS } from "./application/ports/revoked-sessions.port";
import type { RevokedSessionsPort } from "./application/ports/revoked-sessions.port";
import { SessionIssuer } from "./application/use-cases/session-issuer";
import { RefreshSessionUseCase } from "./application/use-cases/refresh-session.use-case";
import { LogoutUseCase } from "./application/use-cases/logout.use-case";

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
      provide: REVOKED_SESSIONS,
      useFactory: async (sessions: SessionRepositoryPort, config: ConfigType<typeof jwtConfig>) => {
        const ttlMs = config.accessTtlSeconds * 1000;
        const revoked = new InMemoryRevokedSessions(ttlMs);
        for (const id of await sessions.findRevokedSince(new Date(Date.now() - ttlMs))) revoked.add(id);
        return revoked;
      },
      inject: [SESSION_REPOSITORY, jwtConfig.KEY],
    },
    { provide: USER_REPOSITORY, useClass: PrismaUserRepository },
    { provide: PASSWORD_HASHER, useClass: BcryptPasswordHasher },
    {
      provide: LOGIN_ATTEMPTS,
      useFactory: (config: ConfigType<typeof securityConfig>) => new InMemoryLoginAttempts(config),
      inject: [securityConfig.KEY],
    },
    AuthRateLimitGuard,
    JwtTokenService,
    { provide: TOKEN_SERVICE, useExisting: JwtTokenService },
  ],
  // export TOKEN_SERVICE de AccessTokenGuard (dang ky global o app.module.ts) inject duoc
  exports: [TOKEN_SERVICE],
})
export class IdentityModule {}
