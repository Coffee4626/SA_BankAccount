import { BcryptPasswordHasher } from '@src/modules/identity/infrastructure/security/bcrypt-password-hasher';
import * as bcrypt from 'bcrypt';

jest.mock('bcrypt');

describe('BcryptPasswordHasher', () => {
  let hasher: BcryptPasswordHasher;
  const mockConfig = {
    port: 3000,
    globalPrefix: 'api/v1',
    bcryptRounds: 10,
    bcryptMaxConcurrent: 0,
    bcryptMaxQueue: 0,
    bcryptQueueTimeoutMs: 500,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    hasher = new BcryptPasswordHasher(mockConfig as any);
  });

  it('hash() gọi bcrypt.hash với plaintext và số rounds từ config', async () => {
    (bcrypt.hash as jest.Mock).mockResolvedValue('hashed_output');

    const result = await hasher.hash('plainSecret123');

    expect(bcrypt.hash).toHaveBeenCalledWith('plainSecret123', 10);
    expect(result).toBe('hashed_output');
  });

  it('compare() gọi bcrypt.compare với plaintext và hash', async () => {
    (bcrypt.compare as jest.Mock).mockResolvedValue(true);

    const result = await hasher.compare('plainSecret123', 'hashed_output');

    expect(bcrypt.compare).toHaveBeenCalledWith('plainSecret123', 'hashed_output');
    expect(result).toBe(true);
  });

  it('shares the limit across hash and compare and releases capacity on failure', async () => {
    hasher = new BcryptPasswordHasher({ ...mockConfig, bcryptMaxConcurrent: 1 });
    let failHash!: (error: Error) => void;
    (bcrypt.hash as jest.Mock).mockImplementationOnce(
      () => new Promise<string>((_, reject) => { failHash = reject; }),
    );
    (bcrypt.compare as jest.Mock).mockResolvedValue(true);

    const hashing = hasher.hash('plainSecret123');
    await expect(hasher.compare('plainSecret123', 'hash')).rejects.toMatchObject({
      httpStatus: 503,
      errorCode: 'AUTH_CAPACITY_EXCEEDED',
    });
    expect(bcrypt.compare).not.toHaveBeenCalled();
    failHash(new Error('bcrypt failure'));
    await expect(hashing).rejects.toThrow('bcrypt failure');
    await expect(hasher.compare('plainSecret123', 'hash')).resolves.toBe(true);
  });

  it('hands off capacity in queue order and rejects further arrivals when full', async () => {
    hasher = new BcryptPasswordHasher({ ...mockConfig, bcryptMaxConcurrent: 1, bcryptMaxQueue: 2 });
    let finishHash!: (result: string) => void;
    (bcrypt.hash as jest.Mock).mockImplementationOnce(
      () => new Promise<string>((resolve) => { finishHash = resolve; }),
    );
    (bcrypt.compare as jest.Mock).mockResolvedValue(true);

    const hashing = hasher.hash('first');
    const second = hasher.compare('second', 'hash');
    const third = hasher.compare('third', 'hash');
    await expect(hasher.compare('fourth', 'hash')).rejects.toMatchObject({ httpStatus: 503 });
    expect(bcrypt.compare).not.toHaveBeenCalled();

    finishHash('hashed');
    await expect(Promise.all([hashing, second, third])).resolves.toEqual(['hashed', true, true]);
    expect(bcrypt.compare).toHaveBeenNthCalledWith(1, 'second', 'hash');
    expect(bcrypt.compare).toHaveBeenNthCalledWith(2, 'third', 'hash');
  });

  it('removes an expired request and admits a replacement', async () => {
    jest.useFakeTimers();
    try {
      hasher = new BcryptPasswordHasher({ ...mockConfig, bcryptMaxConcurrent: 1, bcryptMaxQueue: 1 });
      let finishHash!: (result: string) => void;
      (bcrypt.hash as jest.Mock).mockImplementationOnce(
        () => new Promise<string>((resolve) => { finishHash = resolve; }),
      );
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);

      const hashing = hasher.hash('first');
      const expiration = expect(hasher.compare('expired', 'hash')).rejects.toMatchObject({ httpStatus: 503 });
      await jest.advanceTimersByTimeAsync(mockConfig.bcryptQueueTimeoutMs);
      await expiration;

      const replacement = hasher.compare('replacement', 'hash');
      finishHash('hashed');
      await expect(Promise.all([hashing, replacement])).resolves.toEqual(['hashed', true]);
      expect(bcrypt.compare).toHaveBeenCalledTimes(1);
      expect(bcrypt.compare).toHaveBeenCalledWith('replacement', 'hash');
    } finally {
      jest.useRealTimers();
    }
  });

  it('needsRehash: true khi số vòng trong hash khác cấu hình hiện tại', () => {
    const h = new BcryptPasswordHasher({ ...mockConfig, bcryptRounds: 10 });
    expect(h.needsRehash('$2b$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234')).toBe(false);
    expect(h.needsRehash('$2b$12$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234')).toBe(true);
    expect(h.needsRehash('not-a-bcrypt-hash')).toBe(true);
  });
});
