import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { ConfigService } from '@nestjs/config';
import { DatabaseService } from '../src/infrastructure/database/database.service';
import { MigrationService } from '../src/infrastructure/database/migration.service';
import { AppEnv, validateEnv } from '../src/infrastructure/config/env.schema';

describe('DatabaseService & MigrationService', () => {
  it('returns true when SELECT 1 succeeds and false when it fails', async () => {
    const env = validateEnv({ NODE_ENV: 'test' });
    const config = new ConfigService<AppEnv, true>(env);
    const db = new DatabaseService(config);

    const pool = db.getPool() as unknown as { query: jest.Mock; end: jest.Mock };
    pool.query = jest.fn().mockResolvedValueOnce({ rows: [{ '?column?': 1 }] });
    await expect(db.healthCheck()).resolves.toBe(true);

    pool.query = jest.fn().mockRejectedValueOnce(new Error('connection refused'));
    await expect(db.healthCheck()).resolves.toBe(false);

    pool.end = jest.fn().mockResolvedValue(undefined);
    await db.onModuleDestroy();
  });

  it('applies only pending .sql migrations in lexical order', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pr-review-mig-'));
    await fs.writeFile(path.join(tmpDir, '001_init.sql'), 'SELECT 1;', 'utf8');
    await fs.writeFile(path.join(tmpDir, '002_next.sql'), 'SELECT 2;', 'utf8');

    const queryMock = jest
      .fn()
      .mockResolvedValueOnce({ rows: [] }) // pg_advisory_lock
      .mockResolvedValueOnce({ rows: [] }) // CREATE TABLE IF NOT EXISTS schema_migrations
      .mockResolvedValueOnce({ rows: [{ version: '001_init.sql' }] }) // existing versions
      .mockResolvedValue({ rows: [] }); // BEGIN, SQL, INSERT, COMMIT, pg_advisory_unlock

    const releaseMock = jest.fn();
    const fakeDb = {
      getPool: () => ({
        connect: async () => ({
          query: queryMock,
          release: releaseMock,
        }),
      }),
    } as unknown as DatabaseService;

    const migrationService = new MigrationService(fakeDb);
    const applied = await migrationService.runMigrations(tmpDir);

    expect(applied).toEqual(['002_next.sql']);
    expect(releaseMock).toHaveBeenCalledTimes(1);

    await fs.rm(tmpDir, { recursive: true, force: true });
  });
});
