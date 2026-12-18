import { Injectable } from '@nestjs/common';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { DatabaseService } from './database.service';

const MIGRATION_ADVISORY_LOCK_ID = 74829104;

@Injectable()
export class MigrationService {
  constructor(private readonly database: DatabaseService) {}

  /**
   * Runs any pending .sql migrations in lexical order inside per-file transactions,
   * serialized across processes/workers via a PostgreSQL advisory lock.
   */
  async runMigrations(migrationsDir?: string): Promise<string[]> {
    const dir = migrationsDir ?? path.join(__dirname, 'migrations');
    const pool = this.database.getPool();
    const client = await pool.connect();
    const appliedNow: string[] = [];

    try {
      await client.query('SELECT pg_advisory_lock($1)', [
        MIGRATION_ADVISORY_LOCK_ID,
      ]);

      await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version VARCHAR(255) PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      const entries = await fs.readdir(dir);
      const sqlFiles = entries.filter((f) => f.endsWith('.sql')).sort();

      const existing = await client.query<{ version: string }>(
        'SELECT version FROM schema_migrations',
      );
      const appliedSet = new Set(existing.rows.map((r) => r.version));

      for (const file of sqlFiles) {
        if (appliedSet.has(file)) {
          continue;
        }
        const sql = await fs.readFile(path.join(dir, file), 'utf8');
        await client.query('BEGIN');
        try {
          await client.query(sql);
          await client.query(
            'INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING',
            [file],
          );
          await client.query('COMMIT');
          appliedNow.push(file);
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        }
      }

      return appliedNow;
    } finally {
      try {
        await client.query('SELECT pg_advisory_unlock($1)', [
          MIGRATION_ADVISORY_LOCK_ID,
        ]);
      } finally {
        client.release();
      }
    }
  }
}
