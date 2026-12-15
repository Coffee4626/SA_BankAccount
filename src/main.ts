import cluster from "node:cluster";
import { config as loadDotenv } from "dotenv";
import { NestFactory } from "@nestjs/core";
import { NestExpressApplication } from "@nestjs/platform-express";
import helmet from "helmet";
import { AppModule } from "./app.module";
import { requestIdMiddleware } from "@src/common/http/middleware";
import { GlobalExceptionFilter } from "@src/common/http/filters";
import {
  ResponseEnvelopeInterceptor,
  HttpLoggingInterceptor,
} from "@src/common/http/interceptors";
import { createGlobalValidationPipe } from "@src/common/http/pipes";
import { LoggerService } from "@src/common/observability";
import { setupSwagger } from "@src/common/http/swagger/swagger.config";
import { validateEnv } from "@src/common/config";
import { runCluster } from "./cluster";

async function bootstrap() {
  // bufferLogs: true để log trong lúc khởi động (trước khi LoggerService sẵn sàng)
  // không bị mất, rồi flush lại khi useLogger() được gọi.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });
  app.useLogger(app.get(LoggerService));

  app.setGlobalPrefix("api/v1");

  // Header bảo mật mặc định của helmet (nosniff, frame-ancestors, HSTS, ẩn X-Powered-By...).
  // CSP chỉ bật ở production: Swagger UI (chỉ có ở môi trường khác production) cần script inline.
  app.use(
    helmet({
      contentSecurityPolicy: process.env.NODE_ENV === "production" ? undefined : false,
    }),
  );
  // API chỉ nhận JSON nhỏ: giới hạn 16 KB (mặc định Express là 100 KB).
  app.useBodyParser("json", { limit: "16kb" });
  // CORS không bật: trình duyệt ở domain khác không gọi được API (mặc định của Nest).

  app.use(requestIdMiddleware);
  app.useGlobalFilters(new GlobalExceptionFilter());
  app.useGlobalInterceptors(
    new HttpLoggingInterceptor(),
    new ResponseEnvelopeInterceptor(),
  );
  app.useGlobalPipes(createGlobalValidationPipe());
  app.enableShutdownHooks();

  // Setup Swagger UI & OpenAPI JSON spec
  setupSwagger(app);

  await app.listen(process.env.PORT ?? 3000);
}
// API_WORKERS > 1: tiến trình chính kiểm cấu hình (lỗi thì dừng ngay, không fork),
// rồi fork N tiến trình con, mỗi con chạy bootstrap() với pool DB riêng.
// Nạp .env như ConfigModule (biến đã có trong môi trường được ưu tiên, không bị ghi đè).
loadDotenv({ quiet: true });
const env = validateEnv(process.env);
if (env.API_WORKERS > 1 && cluster.isPrimary) {
  runCluster(env.API_WORKERS);
} else {
  bootstrap();
}
