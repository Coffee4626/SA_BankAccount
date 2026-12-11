// src/modules/identity/identity.module.ts
import { Module } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import securityConfig from "@src/common/config/security.config";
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
        tokens: TokenServicePort,
        attempts: LoginAttemptsPort,
      ) => {
        const useCase = new LoginUseCase(repository, hasher, tokens, attempts);
        await useCase.prepareDummyHash();
        return useCase;
      },
      inject: [USER_REPOSITORY, PASSWORD_HASHER, TOKEN_SERVICE, LOGIN_ATTEMPTS],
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
