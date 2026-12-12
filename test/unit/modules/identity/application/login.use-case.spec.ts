import { LoginUseCase } from '@src/modules/identity/application/use-cases/login.use-case';
import { UserRepositoryPort } from '@src/modules/identity/application/ports/user.repository.port';
import { PasswordHasherPort } from '@src/modules/identity/application/ports/password-hasher.port';
import { TokenServicePort } from '@src/common/security/ports/token-service.port';
import { User } from '@src/modules/identity/domain/entities/user.entity';
import { InvalidCredentialsError, TooManyLoginAttemptsError } from '@src/modules/identity/domain/errors/identity.errors';
import { InMemoryLoginAttempts } from '@src/modules/identity/infrastructure/security/in-memory-login-attempts';
import { SessionIssuer } from '@src/modules/identity/application/use-cases/session-issuer';
import { SessionRepositoryPort } from '@src/modules/identity/application/ports/session.repository.port';

describe('LoginUseCase', () => {
  let useCase: LoginUseCase;
  let mockUserRepo: jest.Mocked<UserRepositoryPort>;
  let mockPasswordHasher: jest.Mocked<PasswordHasherPort>;
  let mockTokenService: jest.Mocked<TokenServicePort>;
  let attempts: InMemoryLoginAttempts;
  let clock: number;

  beforeEach(() => {
    mockUserRepo = {
      findByEmail: jest.fn(),
      create: jest.fn(),
      updatePasswordHash: jest.fn(),
    };
    mockPasswordHasher = {
      hash: jest.fn(),
      compare: jest.fn(),
      needsRehash: jest.fn().mockReturnValue(false),
    };
    mockTokenService = {
      signAccessToken: jest.fn(),
      verifyAccessToken: jest.fn(),
    };
    clock = 1_000_000;
    attempts = new InMemoryLoginAttempts({ loginMaxFailures: 3, loginLockSeconds: 60 }, () => clock);
    const sessions = { create: jest.fn().mockResolvedValue('sess-1') } as unknown as SessionRepositoryPort;
    useCase = new LoginUseCase(mockUserRepo, mockPasswordHasher, new SessionIssuer(sessions, mockTokenService, 7), attempts);
  });

  const makeUser = () => new User('user-123', 'test@example.com', 'Nguyen Van A', 'hashed_password', new Date(), new Date());

  it('khoá email sau N lần sai, kể cả email không tồn tại, và không chạy bcrypt khi đang khoá', async () => {
    mockUserRepo.findByEmail.mockResolvedValue(null);
    mockPasswordHasher.compare.mockResolvedValue(false);
    for (let i = 0; i < 3; i++) {
      await expect(useCase.execute({ email: 'ghost@example.com', password: 'x' })).rejects.toThrow(InvalidCredentialsError);
    }
    mockPasswordHasher.compare.mockClear();
    const locked = useCase.execute({ email: ' Ghost@Example.com ', password: 'x' });
    await expect(locked).rejects.toThrow(TooManyLoginAttemptsError);
    await expect(locked).rejects.toMatchObject({ httpStatus: 429, retryAfterSeconds: 60 });
    expect(mockPasswordHasher.compare).not.toHaveBeenCalled();

    clock += 60_000; // hết thời gian khoá
    await expect(useCase.execute({ email: 'ghost@example.com', password: 'x' })).rejects.toThrow(InvalidCredentialsError);
  });

  it('đăng nhập đúng xoá bộ đếm sai', async () => {
    mockUserRepo.findByEmail.mockResolvedValue(makeUser());
    mockTokenService.signAccessToken.mockResolvedValue('jwt');
    mockPasswordHasher.compare.mockResolvedValueOnce(false).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await expect(useCase.execute({ email: 'test@example.com', password: 'bad' })).rejects.toThrow(InvalidCredentialsError);
    await expect(useCase.execute({ email: 'test@example.com', password: 'bad' })).rejects.toThrow(InvalidCredentialsError);
    await useCase.execute({ email: 'test@example.com', password: 'good' });
    mockPasswordHasher.compare.mockResolvedValue(false);
    await expect(useCase.execute({ email: 'test@example.com', password: 'bad' })).rejects.toThrow(InvalidCredentialsError);
    await expect(useCase.execute({ email: 'test@example.com', password: 'bad' })).rejects.toThrow(InvalidCredentialsError);
  });

  it('băm lại mật khẩu khi hash dùng số vòng cũ', async () => {
    mockUserRepo.findByEmail.mockResolvedValue(makeUser());
    mockPasswordHasher.compare.mockResolvedValue(true);
    mockPasswordHasher.needsRehash.mockReturnValue(true);
    mockPasswordHasher.hash.mockResolvedValue('new-hash');
    mockTokenService.signAccessToken.mockResolvedValue('jwt');
    await useCase.execute({ email: 'test@example.com', password: 'Password123!' });
    expect(mockPasswordHasher.hash).toHaveBeenCalledWith('Password123!');
    expect(mockUserRepo.updatePasswordHash).toHaveBeenCalledWith('user-123', 'new-hash');
  });

  it('lỗi khi băm lại không làm hỏng lần đăng nhập', async () => {
    mockUserRepo.findByEmail.mockResolvedValue(makeUser());
    mockPasswordHasher.compare.mockResolvedValue(true);
    mockPasswordHasher.needsRehash.mockReturnValue(true);
    mockPasswordHasher.hash.mockRejectedValue(new Error('busy'));
    mockTokenService.signAccessToken.mockResolvedValue('jwt');
    await expect(useCase.execute({ email: 'test@example.com', password: 'p' })).resolves.toMatchObject({ accessToken: 'jwt' });
    expect(mockUserRepo.updatePasswordHash).not.toHaveBeenCalled();
  });

  it('đăng nhập thành công khi email và password đúng', async () => {
    const command = {
      email: ' Test@Example.COM ',
      password: 'Password123!',
    };

    const user = new User(
      'user-123',
      'test@example.com',
      'Nguyen Van A',
      'hashed_password',
      new Date('2026-01-01T00:00:00.000Z'),
      new Date('2026-01-01T00:00:00.000Z'),
    );

    mockUserRepo.findByEmail.mockResolvedValue(user);
    mockPasswordHasher.compare.mockResolvedValue(true);
    mockTokenService.signAccessToken.mockResolvedValue('jwt.token.here');

    const result = await useCase.execute(command);

    expect(mockUserRepo.findByEmail).toHaveBeenCalledWith('test@example.com');
    expect(mockPasswordHasher.compare).toHaveBeenCalledWith(
      'Password123!',
      'hashed_password',
    );
    expect(mockTokenService.signAccessToken).toHaveBeenCalledWith('user-123', 'sess-1');
    expect(result).toEqual({
      accessToken: 'jwt.token.here',
      refreshToken: expect.any(String),
      refreshTokenExpiresAt: expect.any(Date),
      user: {
        id: 'user-123',
        email: 'test@example.com',
        fullName: 'Nguyen Van A',
        createAt: '2026-01-01T00:00:00.000Z',
      },
    });
    expect(result.user).not.toHaveProperty('passwordHash');
  });

  it('ném InvalidCredentialsError khi email không tồn tại (vẫn gọi compare với dummy hash để chống timing attack)', async () => {
    const command = {
      email: 'notfound@example.com',
      password: 'Password123!',
    };

    mockUserRepo.findByEmail.mockResolvedValue(null);
    mockPasswordHasher.compare.mockResolvedValue(false);

    await expect(useCase.execute(command)).rejects.toThrow(InvalidCredentialsError);
    expect(mockPasswordHasher.compare).toHaveBeenCalled();
    expect(mockTokenService.signAccessToken).not.toHaveBeenCalled();
  });

  it('dummy hash được tạo bằng chính passwordHasher (cùng BCRYPT_ROUNDS) và chỉ tạo một lần', async () => {
    mockUserRepo.findByEmail.mockResolvedValue(null);
    mockPasswordHasher.hash.mockResolvedValue('dummy-hash-from-hasher');
    mockPasswordHasher.compare.mockResolvedValue(false);

    await useCase.prepareDummyHash();
    await expect(useCase.execute({ email: 'a@example.com', password: 'pw' })).rejects.toThrow(InvalidCredentialsError);
    await expect(useCase.execute({ email: 'b@example.com', password: 'pw' })).rejects.toThrow(InvalidCredentialsError);

    expect(mockPasswordHasher.hash).toHaveBeenCalledTimes(1);
    expect(mockPasswordHasher.compare).toHaveBeenNthCalledWith(1, 'pw', 'dummy-hash-from-hasher');
    expect(mockPasswordHasher.compare).toHaveBeenNthCalledWith(2, 'pw', 'dummy-hash-from-hasher');
  });

  it('ném InvalidCredentialsError khi email đúng nhưng password sai', async () => {
    const command = {
      email: 'test@example.com',
      password: 'WrongPassword!',
    };

    const user = new User(
      'user-123',
      'test@example.com',
      'Nguyen Van A',
      'hashed_password',
      new Date(),
      new Date(),
    );

    mockUserRepo.findByEmail.mockResolvedValue(user);
    mockPasswordHasher.compare.mockResolvedValue(false);

    await expect(useCase.execute(command)).rejects.toThrow(InvalidCredentialsError);
    expect(mockTokenService.signAccessToken).not.toHaveBeenCalled();
  });

  it('hai trường hợp lỗi (email không tồn tại vs sai password) phải ném CÙNG một loại error và errorCode', async () => {
    mockUserRepo.findByEmail.mockResolvedValue(null);
    mockPasswordHasher.compare.mockResolvedValue(false);

    let error1: InvalidCredentialsError | null = null;
    try {
      await useCase.execute({ email: 'none@example.com', password: 'pw' });
    } catch (err) {
      error1 = err as InvalidCredentialsError;
    }

    const user = new User('id', 'exists@example.com', 'A', 'hash', new Date(), new Date());
    mockUserRepo.findByEmail.mockResolvedValue(user);

    let error2: InvalidCredentialsError | null = null;
    try {
      await useCase.execute({ email: 'exists@example.com', password: 'wrong' });
    } catch (err) {
      error2 = err as InvalidCredentialsError;
    }

    expect(error1).toBeInstanceOf(InvalidCredentialsError);
    expect(error2).toBeInstanceOf(InvalidCredentialsError);
    expect(error1?.errorCode).toBe(error2?.errorCode);
    expect(error1?.httpStatus).toBe(error2?.httpStatus);
  });
});
