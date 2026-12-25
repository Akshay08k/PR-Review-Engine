import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool, PoolConfig, QueryResult, QueryResultRow } from 'pg';
import { AppEnv } from '../config/env.schema';

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly pool: Pool;
  private poolEnded = false;

  constructor(private readonly config: ConfigService<AppEnv, true>) {
    const databaseUrl = this.config.get('DATABASE_URL', { infer: true });
    const max = this.config.get('DB_POOL_MAX', { infer: true });

    const poolConfig: PoolConfig = databaseUrl
      ? { connectionString: databaseUrl, max }
      : {
          host: this.config.get('DB_HOST', { infer: true }),
          port: this.config.get('DB_PORT', { infer: true }),
          database: this.config.get('DB_NAME', { infer: true }),
          user: this.config.get('DB_USER', { infer: true }),
          password: this.config.get('DB_PASSWORD', { infer: true }),
          max,
        };

    this.pool = new Pool(poolConfig);
  }

  /**
   * Executes a parameterized SQL query against the PostgreSQL connection pool.
   */
  async query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: unknown[],
  ): Promise<QueryResult<T>> {
    return this.pool.query<T>(sql, params);
  }

  /**
   * Exposes the underlying pg Pool for transactional or migration operations.
   */
  getPool(): Pool {
    return this.pool;
  }

  /**
   * Verifies PostgreSQL connectivity with a lightweight query.
   */
  async healthCheck(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.poolEnded) {
      this.poolEnded = true;
      await this.pool.end();
    }
  }
}
