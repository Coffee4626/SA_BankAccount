import { ApiProperty } from "@nestjs/swagger";
import { IsNotEmpty, IsString, MaxLength } from "class-validator";

export class RefreshTokenDto {
  @ApiProperty({ description: "Refresh token nhận được lúc đăng nhập hoặc lần refresh trước. Mỗi token dùng 1 lần.", maxLength: 128 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  refreshToken!: string;
}
