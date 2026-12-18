import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import {
  ReviewJobError,
  ReviewJobRecord,
  ReviewJobStatus,
} from './jobs.types';

interface JobRow {
  id: string;
  pr_revision_id: string;
  repository_id: string;
  head_commit_sha: string;
  status: ReviewJobStatus;
  attempts: number;
  max_attempts: number;
  available_at: Date;
  locked_at: Date | null;
  locked_by: string | null;
  payload: Record<string, unknown>;
  last_error: ReviewJobError | null;
  created_at: Date;
  updated_at: Date;
  completed_at: Date | null;
}

@Injectable()
export class JobsRepository {
  constructor(private readonly database: DatabaseService) {}

  async enqueueReviewJob(params: {
    prRevisionId: string;
    repositoryId: string;
    headCommitSha: string;
    maxAttempts?: number;
    payload?: Record<string, unknown>;
  }): Promise<ReviewJobRecord> {
    const existing = await this.database.query<JobRow>(
      `
      SELECT * FROM review_jobs
      WHERE pr_revision_id = $1 AND status IN ('queued', 'running')
      ORDER BY created_at DESC
      LIMIT 1
      `,
      [params.prRevisionId],
    );
    if (existing.rows[0]) {
      return this.mapJob(existing.rows[0]);
    }

    const res = await this.database.query<JobRow>(
      `
      INSERT INTO review_jobs (
        pr_revision_id, repository_id, head_commit_sha, max_attempts, payload
      )
      VALUES ($1, $2, $3, $4, $5::jsonb)
      RETURNING *
      `,
      [
        params.prRevisionId,
        params.repositoryId,
        params.headCommitSha,
        params.maxAttempts ?? 3,
        JSON.stringify(params.payload ?? {}),
      ],
    );
    return this.mapJob(res.rows[0]);
  }

  /**
   * Claims the next available queued job atomically using PostgreSQL FOR UPDATE SKIP LOCKED.
   */
  async claimNextJob(workerId: string): Promise<ReviewJobRecord | null> {
    const client = await this.database.getPool().connect();
    try {
      await client.query('BEGIN');

      const res = await client.query<JobRow>(
        `
        SELECT * FROM review_jobs
        WHERE status = 'queued'
          AND available_at <= NOW()
        ORDER BY created_at ASC
        FOR UPDATE SKIP LOCKED
        LIMIT 1
        `,
      );
      if (!res.rows[0]) {
        await client.query('COMMIT');
        return null;
      }

      const updated = await client.query<JobRow>(
        `
        UPDATE review_jobs
        SET status = 'running',
            attempts = attempts + 1,
            locked_at = NOW(),
            locked_by = $2,
            updated_at = NOW()
        WHERE id = $1
        RETURNING *
        `,
        [res.rows[0].id, workerId],
      );

      await client.query('COMMIT');
      return this.mapJob(updated.rows[0]);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async completeJob(jobId: string): Promise<ReviewJobRecord> {
    const res = await this.database.query<JobRow>(
      `
      UPDATE review_jobs
      SET status = 'completed',
          completed_at = NOW(),
          last_error = NULL,
          updated_at = NOW()
      WHERE id = $1
      RETURNING *
      `,
      [jobId],
    );
    return this.mapJob(res.rows[0]);
  }

  async failJob(
    jobId: string,
    error: ReviewJobError,
    retryDelayMs = 1000,
  ): Promise<ReviewJobRecord> {
    const nextAvailable = new Date(Date.now() + Math.max(0, retryDelayMs));
    const res = await this.database.query<JobRow>(
      `
      UPDATE review_jobs
      SET last_error = $2::jsonb,
          status = CASE
            WHEN $3::boolean AND attempts < max_attempts THEN 'queued'
            ELSE 'failed'
          END,
          available_at = CASE
            WHEN $3::boolean AND attempts < max_attempts THEN $4
            ELSE available_at
          END,
          locked_at = NULL,
          locked_by = NULL,
          updated_at = NOW()
      WHERE id = $1
      RETURNING *
      `,
      [jobId, JSON.stringify(error), error.retryable, nextAvailable],
    );
    return this.mapJob(res.rows[0]);
  }

  async findJobById(jobId: string): Promise<ReviewJobRecord | null> {
    const res = await this.database.query<JobRow>(
      'SELECT * FROM review_jobs WHERE id = $1',
      [jobId],
    );
    return res.rows[0] ? this.mapJob(res.rows[0]) : null;
  }

  private mapJob(row: JobRow): ReviewJobRecord {
    return {
      id: row.id,
      prRevisionId: row.pr_revision_id,
      repositoryId: row.repository_id,
      headCommitSha: row.head_commit_sha,
      status: row.status,
      attempts: Number(row.attempts),
      maxAttempts: Number(row.max_attempts),
      availableAt: new Date(row.available_at),
      lockedAt: row.locked_at ? new Date(row.locked_at) : null,
      lockedBy: row.locked_by,
      payload: row.payload ?? {},
      lastError: row.last_error,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
      completedAt: row.completed_at ? new Date(row.completed_at) : null,
    };
  }
}
