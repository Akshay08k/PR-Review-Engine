import { validateEnv } from '../src/infrastructure/config/env.schema';

describe('Environment Configuration Validation', () => {
  it('applies sensible defaults when optional values are omitted', () => {
    const config = validateEnv({});
    expect(config.NODE_ENV).toBe('development');
    expect(config.PORT).toBe(3000);
    expect(config.DB_HOST).toBe('localhost');
    expect(config.DB_PORT).toBe(5432);
    expect(config.DB_NAME).toBe('pr_review_engine');
    expect(config.LOG_LEVEL).toBe('info');
  });

  it('parses valid overrides', () => {
    const config = validateEnv({
      NODE_ENV: 'production',
      PORT: '4000',
      LOG_LEVEL: 'warn',
      DATABASE_URL: 'postgres://user:pass@db:5432/app',
    });

    expect(config.NODE_ENV).toBe('production');
    expect(config.PORT).toBe(4000);
    expect(config.LOG_LEVEL).toBe('warn');
    expect(config.DATABASE_URL).toBe('postgres://user:pass@db:5432/app');
  });

  it('throws a clear error on invalid environment values', () => {
    expect(() =>
      validateEnv({
        PORT: 'not-a-number',
        NODE_ENV: 'staging',
      }),
    ).toThrow(/Invalid environment configuration/);
  });

  it('normalizes empty optional AI env strings to undefined', () => {
    const config = validateEnv({
      AI_PROVIDER: 'openai_compatible',
      AI_BASE_URL: '',
      AI_API_KEY: '   ',
      AI_MODEL: '',
    });

    expect(config.AI_PROVIDER).toBe('openai_compatible');
    expect(config.AI_BASE_URL).toBeUndefined();
    expect(config.AI_API_KEY).toBeUndefined();
    expect(config.AI_MODEL).toBeUndefined();
  });
});
