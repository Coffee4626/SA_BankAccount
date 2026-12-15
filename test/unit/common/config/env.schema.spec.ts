import { validateEnv, NodeEnv } from '@src/common/config/env.schema';

describe('validateEnv', () => {
  const validConfig = {
    NODE_ENV: 'development',
    PORT: '3000',
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
    JWT_ACCESS_SECRET: 'super-secret-key-123',
    JWT_ACCESS_TTL: '60m',
    BCRYPT_ROUNDS: '10',
  };

  it('pass với config hợp lệ', () => {
    expect(() => validateEnv(validConfig)).not.toThrow();
  });

  describe('NODE_ENV', () => {
    it('chấp nhận "development"', () => {
      const config = { ...validConfig, NODE_ENV: 'development' };
      const result = validateEnv(config);
      expect(result.NODE_ENV).toBe(NodeEnv.DEVELOPMENT);
    });

    it('chấp nhận "test"', () => {
      const config = { ...validConfig, NODE_ENV: 'test' };
      const result = validateEnv(config);
      expect(result.NODE_ENV).toBe(NodeEnv.TEST);
    });

    it('chấp nhận "production"', () => {
      const config = { ...validConfig, NODE_ENV: 'production' };
      const result = validateEnv(config);
      expect(result.NODE_ENV).toBe(NodeEnv.PRODUCTION);
    });

    it('throw khi NODE_ENV không hợp lệ', () => {
      const config = { ...validConfig, NODE_ENV: 'staging' };
      expect(() => validateEnv(config)).toThrow('Invalid environment variables');
    });
  });

  describe('PORT', () => {
    it('convert string sang number', () => {
      const config = { ...validConfig, PORT: '8080' };
      const result = validateEnv(config);
      expect(result.PORT).toBe(8080);
      expect(typeof result.PORT).toBe('number');
    });

    it('throw khi PORT < 1', () => {
      const config = { ...validConfig, PORT: '0' };
      expect(() => validateEnv(config)).toThrow('Invalid environment variables');
    });

    it('throw khi PORT > 65535', () => {
      const config = { ...validConfig, PORT: '70000' };
      expect(() => validateEnv(config)).toThrow('Invalid environment variables');
    });

    it('throw khi PORT không phải số', () => {
      const config = { ...validConfig, PORT: 'abc' };
      expect(() => validateEnv(config)).toThrow('Invalid environment variables');
    });
  });

  describe('DATABASE_URL', () => {
    it('throw khi DATABASE_URL rỗng', () => {
      const config = { ...validConfig, DATABASE_URL: '' };
      expect(() => validateEnv(config)).toThrow('Invalid environment variables');
    });

    it('throw khi thiếu DATABASE_URL', () => {
      const config = { ...validConfig };
      delete (config as any).DATABASE_URL;
      expect(() => validateEnv(config)).toThrow('Invalid environment variables');
    });
  });

  describe('JWT_ACCESS_SECRET', () => {
    it('throw khi JWT_ACCESS_SECRET rỗng', () => {
      const config = { ...validConfig, JWT_ACCESS_SECRET: '' };
      expect(() => validateEnv(config)).toThrow('Invalid environment variables');
    });

    it('throw khi thiếu JWT_ACCESS_SECRET', () => {
      const config = { ...validConfig };
      delete (config as any).JWT_ACCESS_SECRET;
      expect(() => validateEnv(config)).toThrow('Invalid environment variables');
    });
  });

  describe('JWT_ACCESS_TTL', () => {
    it('có giá trị mặc định "15m"', () => {
      const config = { ...validConfig };
      delete (config as any).JWT_ACCESS_TTL;
      const result = validateEnv(config);
      expect(result.JWT_ACCESS_TTL).toBe('15m');
    });

    it('từ chối định dạng không đọc được (chỉ nhận số giây hoặc số + s/m/h/d)', () => {
      expect(() => validateEnv({ ...validConfig, JWT_ACCESS_TTL: '2 days' })).toThrow(/JWT_ACCESS_TTL/);
      expect(() => validateEnv({ ...validConfig, JWT_ACCESS_TTL: '900' })).not.toThrow();
    });
  });

  describe('JWT_REFRESH_TTL_DAYS', () => {
    it('mặc định 7, giới hạn 1–90', () => {
      expect(validateEnv(validConfig).JWT_REFRESH_TTL_DAYS).toBe(7);
      expect(() => validateEnv({ ...validConfig, JWT_REFRESH_TTL_DAYS: '0' })).toThrow(/JWT_REFRESH_TTL_DAYS/);
      expect(() => validateEnv({ ...validConfig, JWT_REFRESH_TTL_DAYS: '91' })).toThrow(/JWT_REFRESH_TTL_DAYS/);
    });

    it('chấp nhận custom TTL', () => {
      const config = { ...validConfig, JWT_ACCESS_TTL: '30m' };
      const result = validateEnv(config);
      expect(result.JWT_ACCESS_TTL).toBe('30m');
    });
  });

  describe('BCRYPT_ROUNDS', () => {
    it('có giá trị mặc định 10', () => {
      const config = { ...validConfig };
      delete (config as any).BCRYPT_ROUNDS;
      const result = validateEnv(config);
      expect(result.BCRYPT_ROUNDS).toBe(10);
    });

    it('chấp nhận BCRYPT_ROUNDS từ 4-15', () => {
      expect(() => validateEnv({ ...validConfig, BCRYPT_ROUNDS: '4' })).not.toThrow();
      expect(() => validateEnv({ ...validConfig, BCRYPT_ROUNDS: '15' })).not.toThrow();
    });

    it('throw khi BCRYPT_ROUNDS < 4', () => {
      const config = { ...validConfig, BCRYPT_ROUNDS: '3' };
      expect(() => validateEnv(config)).toThrow('Invalid environment variables');
    });

    it('throw khi BCRYPT_ROUNDS > 15', () => {
      const config = { ...validConfig, BCRYPT_ROUNDS: '16' };
      expect(() => validateEnv(config)).toThrow('Invalid environment variables');
    });
  });

  describe('API_WORKERS, REDIS_URL', () => {
    it('mặc định 1 tiến trình, không cần Redis', () => {
      expect(validateEnv(validConfig)).toEqual(expect.objectContaining({ API_WORKERS: 1, REDIS_URL: undefined }));
    });

    it('nhiều tiến trình mà thiếu REDIS_URL → lỗi', () => {
      expect(() => validateEnv({ ...validConfig, API_WORKERS: '4' })).toThrow('REDIS_URL: required when API_WORKERS > 1');
    });

    it('nhiều tiến trình có REDIS_URL → hợp lệ', () => {
      const env = validateEnv({ ...validConfig, API_WORKERS: '4', REDIS_URL: 'redis://localhost:6379' });
      expect(env.API_WORKERS).toBe(4);
    });

    it('API_WORKERS × DB_POOL_MAX > 97 → lỗi', () => {
      expect(() => validateEnv({ ...validConfig, API_WORKERS: '7', DB_POOL_MAX: '15', REDIS_URL: 'redis://r:6379' }))
        .toThrow('API_WORKERS × DB_POOL_MAX = 105 > 97');
    });

    it('REDIS_URL sai định dạng → lỗi', () => {
      expect(() => validateEnv({ ...validConfig, REDIS_URL: 'localhost:6379' })).toThrow('REDIS_URL');
    });
  });
});

