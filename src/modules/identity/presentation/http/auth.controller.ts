import { successResponse, errorResponse } from '@src/common/http/swagger/response.schemas';
import { userResponseSchema, loginResponseSchema, tokenPairResponseSchema, logoutResponseSchema } from './dto/auth-response.schema';
// src/modules/identity/presentation/http/auth.controller.ts
import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from "@nestjs/common";
import { AuthRateLimitGuard } from "./auth-rate-limit.guard";
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import { CurrentUser, Public } from "@src/common/security/decorators";
import type { AccessTokenPayload } from "@src/common/security/ports";
import { RequestMetadata } from "@src/common/http/decorators";
import type { RequestMeta } from "@src/common/audit";
import { RegisterDto } from "./dto/register.dto";
import { LoginDto } from "./dto/login.dto";
import { RefreshTokenDto } from "./dto/refresh-token.dto";
import { RegisterUserUseCase } from "../../application/use-cases/register-user.use-case";
import { LoginUseCase } from "../../application/use-cases/login.use-case";
import { RefreshSessionUseCase } from "../../application/use-cases/refresh-session.use-case";
import { LogoutUseCase } from "../../application/use-cases/logout.use-case";

@ApiTags('Identity')
@ApiResponse(errorResponse(400, 'VALIDATION_ERROR: dữ liệu đầu vào không hợp lệ.'))
@ApiResponse(errorResponse(500, 'INTERNAL_ERROR: lỗi nội bộ hệ thống.'))
@ApiResponse(errorResponse(429, 'RATE_LIMITED: quá nhiều request từ một IP. Header Retry-After cho biết số giây cần chờ.'))
@UseGuards(AuthRateLimitGuard)
@Controller("auth")
export class AuthController {
  constructor(
    private readonly registerUserUseCase: RegisterUserUseCase,
    private readonly loginUseCase: LoginUseCase,
    private readonly refreshSessionUseCase: RefreshSessionUseCase,
    private readonly logoutUseCase: LogoutUseCase,
  ) {}

  @ApiOperation({ summary: "Dang ky user moi" })
  @ApiResponse(successResponse(201, "Tao user thanh cong", userResponseSchema))
  @ApiResponse(errorResponse(400, "VALIDATION_ERROR: Du lieu khong hop le"))
  @ApiResponse(errorResponse(409, "EMAIL_EXISTS: Email da ton tai"))
  @Public() // BAT BUOC - thieu dong nay se bi AccessTokenGuard chan 401
  @Post("register")
  @HttpCode(HttpStatus.CREATED)
  register(@Body() dto: RegisterDto) {
    // Controller CHI goi use case - khong query DB, khong kiem tra logic,
    // khong tu ky JWT o day.
    return this.registerUserUseCase.execute(dto);
  }

  @ApiOperation({ summary: "Dang nhap, nhan access token va refresh token" })
  @ApiResponse(successResponse(200, "Dang nhap thanh cong", loginResponseSchema))
  @ApiResponse(errorResponse(401, "INVALID_CREDENTIALS: Email hoac mat khau khong dung"))
  @ApiResponse(errorResponse(429, "TOO_MANY_LOGIN_ATTEMPTS: sai mat khau qua nhieu lan, email tam khoa (co Retry-After)"))
  @ApiResponse(errorResponse(503, "AUTH_CAPACITY_EXCEEDED: may chu dang qua tai bcrypt (co Retry-After)"))
  @Public()
  @Post("login")
  @HttpCode(HttpStatus.OK)
  login(@Body() dto: LoginDto, @RequestMetadata() meta: RequestMeta) {
    return this.loginUseCase.execute({ email: dto.email, password: dto.password, meta });
  }

  @ApiOperation({ summary: "Doi refresh token lay cap token moi (token cu het hieu luc)" })
  @ApiResponse(successResponse(200, "Cap token moi", tokenPairResponseSchema))
  @ApiResponse(errorResponse(401, "INVALID_REFRESH_TOKEN: token sai, het han, da dung, hoac phien da bi thu hoi"))
  @Public()
  @Post("refresh")
  @HttpCode(HttpStatus.OK)
  refresh(@Body() dto: RefreshTokenDto) {
    return this.refreshSessionUseCase.execute({ refreshToken: dto.refreshToken });
  }

  @ApiOperation({ summary: "Dang xuat phien hien tai: access token va refresh token cua phien het hieu luc ngay" })
  @ApiBearerAuth("access-token")
  @ApiResponse(successResponse(200, "Da thu hoi phien", logoutResponseSchema))
  @ApiResponse(errorResponse(401, "UNAUTHORIZED: thieu hoac khong chap nhan access token"))
  @Post("logout")
  @HttpCode(HttpStatus.OK)
  logout(@CurrentUser() user: AccessTokenPayload) {
    return this.logoutUseCase.execute({ userId: user.sub, sessionId: user.sid });
  }

  @ApiOperation({ summary: "Dang xuat moi thiet bi: thu hoi moi phien cua user" })
  @ApiBearerAuth("access-token")
  @ApiResponse(successResponse(200, "Da thu hoi cac phien", logoutResponseSchema))
  @ApiResponse(errorResponse(401, "UNAUTHORIZED: thieu hoac khong chap nhan access token"))
  @Post("logout-all")
  @HttpCode(HttpStatus.OK)
  logoutAll(@CurrentUser() user: AccessTokenPayload) {
    return this.logoutUseCase.execute({ userId: user.sub, sessionId: user.sid, allSessions: true });
  }
}
