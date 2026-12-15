import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_GUARD } from "@nestjs/core";
import { RedisModule } from "@src/infrastructure/redis";
import { PrismaModule } from "@src/infrastructure/prisma";
import { IdentityModule } from "@src/modules/identity/identity.module";
import { AccountsModule } from "@src/modules/accounts/accounts.module";
import { MoneyMovementModule } from "@src/modules/money-movement/money-movement.module";
import { AccessTokenGuard } from "@src/common/security/guards";
import { ObservabilityModule } from "@src/common/observability";
import {
  validateEnv,
  appConfig,
  jwtConfig,
  databaseConfig,
  securityConfig,
  redisConfig,
} from "@src/common/config";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
      load: [appConfig, jwtConfig, databaseConfig, securityConfig, redisConfig],
    }),
    ObservabilityModule,
    PrismaModule,
    RedisModule,
    IdentityModule,
    AccountsModule,
    MoneyMovementModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: AccessTokenGuard },
  ],
})
export class AppModule {}
