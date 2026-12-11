import type { TokenServicePort } from "@src/common/security/ports";
import type {
  UserRepositoryPort,
  PasswordHasherPort,
} from "@src/modules/identity/application/ports";
import { randomBytes } from "node:crypto";
import { InvalidCredentialsError } from "@src/modules/identity/domain/errors";

export interface LoginCommand {
  email: string;
  password: string;
}
// Khi email khong ton tai, van chay bcrypt.compare voi mot hash gia de thoi gian
// phan hoi giong truong hop email co that (chong do email qua timing).
// Hash gia PHAI duoc tao bang cung BCRYPT_ROUNDS voi hash that: neu co dinh
// "$2b$12$..." ma he thong dung rounds 10 thi email khong ton tai cham hon ~4 lan
// va lo ra email nao da dang ky.
export class LoginUseCase {
  private dummyHash?: Promise<string>;

  constructor(
    private readonly userRepository: UserRepositoryPort,
    private readonly passwordHasher: PasswordHasherPort,
    private readonly tokenService: TokenServicePort,
  ) {}

  /** Tao san hash gia luc khoi dong de request dau tien khong bi cham hon. */
  prepareDummyHash(): Promise<string> {
    this.dummyHash ??= Promise.resolve()
      .then(() => this.passwordHasher.hash(randomBytes(32).toString("hex")))
      .catch((error: unknown) => {
        this.dummyHash = undefined; // lan sau thu tao lai
        throw error;
      });
    return this.dummyHash;
  }

  async execute(dto: LoginCommand) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const user = await this.userRepository.findByEmail(normalizedEmail);

    // QUAN TRONG: du user co ton tai hay khong, van phai throw DUNG 1 loai loi
    // giong het nhau - khong re nhanh som de tranh tiet lo "email nay co ton tai
    // trong he thong khong" qua noi dung/hanh vi loi.
    const isPasswordValid = user
      ? await this.passwordHasher.compare(dto.password, user.passwordHash)
      : await this.passwordHasher.compare(
          dto.password,
          await this.prepareDummyHash(),
        );

    if (!user || !isPasswordValid) {
      throw new InvalidCredentialsError();
    }

    const accessToken = await this.tokenService.signAccessToken(user.id);

    return {
      accessToken,
      user: user.toSafeObject(),
    };
  }
}
