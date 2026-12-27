import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  BatchCheckpoint,
  ContextHistoryRecord,
  ContextQualityTier,
  ContextSessionError,
  ContextSessionStatus,
  PrContextSessionRecord,
  PreparedContextBundle,
  ReusableCacheEntry,
} from './context-engine.types';

interface SessionRow {
  id: string;
  pr_revision_id: string;
  repository_id: string;
  head_commit_sha: string;
  status: ContextSessionStatus;
  context_quality: ContextQualityTier;
  token_budget: number;
  tokens_used: number;
  retry_count: number;
  max_retries: number;
  last_error: ContextSessionError | null;
  intermediate_checkpoints: BatchCheckpoint[];
  context_bundle: PreparedContextBundle | null;
  expires_at: Date;
  created_at: Date;
  updated_at: Date;
}

interface CacheRow<T = unknown> {
  id: string;
  repository_id: string;
  file_path: string;
  content_hash: string;
  revision_sha: string;
  cache_kind: string;
  payload: T;
  created_at: Date;
  last_accessed_at: Date;
}

interface HistoryRow {
  id: string;
  repository_id: string;
  pull_request_id: string | null;
  commit_sha: string;
  summary: string;
  metadata: Record<string, unknown>;
  created_at: Date;
}

@Injectable()
export class ContextEngineRepository {
  constructor(private readonly database: DatabaseService) {}

  // --- Layer 1: Commit-specific PR Context Sessions ---

  async getOrCreateSession(params: {
    prRevisionId: string;
    repositoryId: string;
    headCommitSha: string;
    tokenBudget: number;
    maxRetries: number;
    expiresAt: Date;
  }): Promise<PrContextSessionRecord> {
    const res = await this.database.query<SessionRow>(
      `
      INSERT INTO pr_context_sessions (
        pr_revision_id, repository_id, head_commit_sha, status,
        token_budget, max_retries, expires_at
      )
      VALUES ($1, $2, $3, 'processing', $4, $5, $6)
      ON CONFLICT (pr_revision_id, head_commit_sha) DO UPDATE
        SET status = CASE
              WHEN pr_context_sessions.status = 'completed' THEN 'completed'
              ELSE 'processing'
            END,
            updated_at = NOW()
      RETURNING *
      `,
      [
        params.prRevisionId,
        params.repositoryId,
        params.headCommitSha,
        params.tokenBudget,
        params.maxRetries,
        params.expiresAt,
      ],
    );
    return this.mapSession(res.rows[0]);
  }

  async findSessionById(id: string): Promise<PrContextSessionRecord | null> {
    const res = await this.database.query<SessionRow>(
      'SELECT * FROM pr_context_sessions WHERE id = $1',
      [id],
    );
    return res.rows[0] ? this.mapSession(res.rows[0]) : null;
  }

  async saveCheckpoints(
    sessionId: string,
    checkpoints: BatchCheckpoint[],
    tokensUsed: number,
  ): Promise<void> {
    await this.database.query(
      `
      UPDATE pr_context_sessions
      SET intermediate_checkpoints = $2::jsonb,
          tokens_used = $3,
          updated_at = NOW()
      WHERE id = $1
      `,
      [sessionId, JSON.stringify(checkpoints), tokensUsed],
    );
  }

  async markSessionCompleted(
    sessionId: string,
    bundle: PreparedContextBundle,
    checkpoints: BatchCheckpoint[],
  ): Promise<PrContextSessionRecord> {
    const res = await this.database.query<SessionRow>(
      `
      UPDATE pr_context_sessions
      SET status = 'completed',
          context_quality = $2,
          tokens_used = $3,
          intermediate_checkpoints = $4::jsonb,
          context_bundle = $5::jsonb,
          last_error = NULL,
          updated_at = NOW()
      WHERE id = $1
      RETURNING *
      `,
      [
        sessionId,
        bundle.contextQuality,
        bundle.stats.totalTokens,
        JSON.stringify(checkpoints),
        JSON.stringify(bundle),
      ],
    );
    return this.mapSession(res.rows[0]);
  }

  async recordSessionFailure(
    sessionId: string,
    error: ContextSessionError,
  ): Promise<PrContextSessionRecord> {
    const res = await this.database.query<SessionRow>(
      `
      UPDATE pr_context_sessions
      SET retry_count = retry_count + 1,
          last_error = $2::jsonb,
          status = CASE
            WHEN NOT $3::boolean OR (retry_count + 1) >= max_retries THEN 'failed'
            ELSE 'pending'
          END,
          updated_at = NOW()
      WHERE id = $1
      RETURNING *
      `,
      [sessionId, JSON.stringify(error), error.retryable],
    );
    return this.mapSession(res.rows[0]);
  }

  async resetSessionForRecompute(
    sessionId: string,
    tokenBudget: number,
    expiresAt: Date,
  ): Promise<PrContextSessionRecord> {
    const res = await this.database.query<SessionRow>(
      `
      UPDATE pr_context_sessions
      SET status = 'processing',
          token_budget = $2,
          tokens_used = 0,
          retry_count = 0,
          intermediate_checkpoints = '[]'::jsonb,
          context_bundle = NULL,
          last_error = NULL,
          expires_at = $3,
          updated_at = NOW()
      WHERE id = $1
      RETURNING *
      `,
      [sessionId, tokenBudget, expiresAt],
    );
    return this.mapSession(res.rows[0]);
  }

  /**
   * Deletes only expired temporary PR Context Sessions.
   * Reusable Context Cache and Context History have independent lifecycles and are untouched.
   */
  async deleteExpiredSessions(now = new Date()): Promise<number> {
    const res = await this.database.query(
      'DELETE FROM pr_context_sessions WHERE expires_at <= $1',
      [now],
    );
    return res.rowCount ?? 0;
  }

  // --- Layer 2: Reusable Context Cache ---

  async getFreshCacheEntry<T = unknown>(
    repositoryId: string,
    filePath: string,
    contentHash: string,
    cacheKind: string,
  ): Promise<ReusableCacheEntry<T> | null> {
    const res = await this.database.query<CacheRow<T>>(
      `
      UPDATE reusable_context_cache
      SET last_accessed_at = NOW()
      WHERE repository_id = $1
        AND file_path = $2
        AND content_hash = $3
        AND cache_kind = $4
      RETURNING *
      `,
      [repositoryId, filePath, contentHash, cacheKind],
    );
    return res.rows[0] ? this.mapCache(res.rows[0]) : null;
  }

  async upsertCacheEntry<T = unknown>(params: {
    repositoryId: string;
    filePath: string;
    contentHash: string;
    revisionSha: string;
    cacheKind: string;
    payload: T;
  }): Promise<ReusableCacheEntry<T>> {
    const res = await this.database.query<CacheRow<T>>(
      `
      INSERT INTO reusable_context_cache (
        repository_id, file_path, content_hash, revision_sha, cache_kind, payload
      )
      VALUES ($1, $2, $3, $4, $5, $6::jsonb)
      ON CONFLICT (repository_id, file_path, content_hash, cache_kind) DO UPDATE
        SET revision_sha = EXCLUDED.revision_sha,
            payload = EXCLUDED.payload,
            last_accessed_at = NOW()
      RETURNING *
      `,
      [
        params.repositoryId,
        params.filePath,
        params.contentHash,
        params.revisionSha,
        params.cacheKind,
        JSON.stringify(params.payload),
      ],
    );
    return this.mapCache(res.rows[0]);
  }

  // --- Layer 3: Context History ---

  async addHistoryEntry(params: {
    repositoryId: string;
    pullRequestId?: string | null;
    commitSha: string;
    summary: string;
    metadata?: Record<string, unknown>;
  }): Promise<ContextHistoryRecord> {
    const res = await this.database.query<HistoryRow>(
      `
      INSERT INTO context_history (
        repository_id, pull_request_id, commit_sha, summary, metadata
      )
      VALUES ($1, $2, $3, $4, $5::jsonb)
      RETURNING *
      `,
      [
        params.repositoryId,
        params.pullRequestId ?? null,
        params.commitSha,
        params.summary,
        JSON.stringify(params.metadata ?? {}),
      ],
    );
    return this.mapHistory(res.rows[0]);
  }

  async listHistoryForRepository(
    repositoryId: string,
    limit = 5,
  ): Promise<ContextHistoryRecord[]> {
    const res = await this.database.query<HistoryRow>(
      `
      SELECT * FROM context_history
      WHERE repository_id = $1
      ORDER BY created_at DESC
      LIMIT $2
      `,
      [repositoryId, Math.min(Math.max(limit, 1), 20)],
    );
    return res.rows.map((r) => this.mapHistory(r));
  }

  private mapSession(row: SessionRow): PrContextSessionRecord {
    return {
      id: row.id,
      prRevisionId: row.pr_revision_id,
      repositoryId: row.repository_id,
      headCommitSha: row.head_commit_sha,
      status: row.status,
      contextQuality: row.context_quality,
      tokenBudget: Number(row.token_budget),
      tokensUsed: Number(row.tokens_used),
      retryCount: Number(row.retry_count),
      maxRetries: Number(row.max_retries),
      lastError: row.last_error,
      intermediateCheckpoints: row.intermediate_checkpoints ?? [],
      contextBundle: row.context_bundle,
      expiresAt: new Date(row.expires_at),
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    };
  }

  private mapCache<T>(row: CacheRow<T>): ReusableCacheEntry<T> {
    return {
      id: row.id,
      repositoryId: row.repository_id,
      filePath: row.file_path,
      contentHash: row.content_hash,
      revisionSha: row.revision_sha,
      cacheKind: row.cache_kind,
      payload: row.payload,
      createdAt: new Date(row.created_at),
      lastAccessedAt: new Date(row.last_accessed_at),
    };
  }

  private mapHistory(row: HistoryRow): ContextHistoryRecord {
    return {
      id: row.id,
      repositoryId: row.repository_id,
      pullRequestId: row.pull_request_id,
      commitSha: row.commit_sha,
      summary: row.summary,
      metadata: row.metadata ?? {},
      createdAt: new Date(row.created_at),
    };
  }
}
