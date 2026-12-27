import { z } from 'zod';

const emptyToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const optionalNonEmptyString = () =>
  z.preprocess(emptyToUndefined, z.string().min(1).optional());

const optionalUrlString = () =>
  z.preprocess(emptyToUndefined, z.string().url().optional());

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  DATABASE_URL: optionalNonEmptyString(),
  DB_HOST: z.string().min(1).default('localhost'),
  DB_PORT: z.coerce.number().int().positive().default(5432),
  DB_NAME: z.string().min(1).default('pr_review_engine'),
  DB_USER: z.string().min(1).default('postgres'),
  DB_PASSWORD: z.string().default('postgres'),
  DB_POOL_MAX: z.coerce.number().int().positive().default(10),
  GITHUB_WEBHOOK_SECRET: optionalNonEmptyString(),
  CONTEXT_SESSION_RETENTION_DAYS: z.coerce.number().int().positive().default(7),
  CONTEXT_DEFAULT_TOKEN_BUDGET: z.coerce.number().int().positive().default(24000),
  CONTEXT_MAX_BATCH_FILES: z.coerce.number().int().positive().default(20),
  CONTEXT_MAX_RETRIES: z.coerce.number().int().nonnegative().default(3),
  AI_PROVIDER: z.enum(['none', 'openai_compatible']).default('none'),
  AI_BASE_URL: optionalUrlString(),
  AI_API_KEY: optionalNonEmptyString(),
  AI_MODEL: optionalNonEmptyString(),
  WORKER_POLL_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  WORKER_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(3000),
  SECURITY_AUTH_REQUIRED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  ALLOWED_REPO_ROOTS: z.preprocess(emptyToUndefined, z.string().optional()),
  JOB_LOCK_TIMEOUT_SECONDS: z.coerce.number().int().positive().default(300),
});

export type AppEnv = z.infer<typeof envSchema>;

/**
 * Validates raw environment variables against the application schema.
 */
export function validateEnv(rawEnv: Record<string, unknown>): AppEnv {
  const parsed = envSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }
  return parsed.data;
}
