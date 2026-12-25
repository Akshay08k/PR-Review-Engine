import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { DiffChangeType, DiffHunk, GitFileDiff } from '../../infrastructure/git/diff-parser';
import {
  ChangedSymbolRef,
  GitProviderName,
  PrChangedFileRecord,
  PrRevisionLifecycleState,
  PrRevisionRecord,
  PrStatus,
  PullRequestRecord,
} from './git-provider.types';

interface PullRequestRow {
  id: string;
  repository_id: string;
  provider: GitProviderName;
  external_pr_number: number;
  title: string;
  description: string;
  author: string;
  source_branch: string;
  target_branch: string;
  status: PrStatus;
  latest_head_sha: string | null;
  created_at: Date;
  updated_at: Date;
}

interface PrRevisionRow {
  id: string;
  pull_request_id: string;
  base_commit_sha: string;
  head_commit_sha: string;
  lifecycle_state: PrRevisionLifecycleState;
  changed_file_count: number;
  created_at: Date;
}

interface PrChangedFileRow {
  id: string;
  pr_revision_id: string;
  file_path: string;
  previous_path: string | null;
  change_type: DiffChangeType;
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
  changed_symbols: ChangedSymbolRef[];
}

@Injectable()
export class PrIntegrationRepository {
  constructor(private readonly database: DatabaseService) {}

  async upsertPullRequestAndRevision(params: {
    repositoryId: string;
    provider: GitProviderName;
    externalPrNumber: number;
    title: string;
    description: string;
    author: string;
    sourceBranch: string;
    targetBranch: string;
    baseCommitSha: string;
    headCommitSha: string;
    status: PrStatus;
    diffs: GitFileDiff[];
    symbolsByFile: Map<string, ChangedSymbolRef[]>;
  }): Promise<{
    pullRequest: PullRequestRecord;
    revision: PrRevisionRecord;
    supersededRevisionCount: number;
    changedFiles: PrChangedFileRecord[];
  }> {
    const client = await this.database.getPool().connect();
    try {
      await client.query('BEGIN');

      const prRes = await client.query<PullRequestRow>(
        `
        INSERT INTO pull_requests (
          repository_id, provider, external_pr_number, title, description,
          author, source_branch, target_branch, status, latest_head_sha
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        ON CONFLICT (repository_id, provider, external_pr_number) DO UPDATE
          SET title = EXCLUDED.title,
              description = EXCLUDED.description,
              source_branch = EXCLUDED.source_branch,
              target_branch = EXCLUDED.target_branch,
              status = EXCLUDED.status,
              latest_head_sha = EXCLUDED.latest_head_sha,
              updated_at = NOW()
        RETURNING *
        `,
        [
          params.repositoryId,
          params.provider,
          params.externalPrNumber,
          params.title,
          params.description,
          params.author,
          params.sourceBranch,
          params.targetBranch,
          params.status,
          params.headCommitSha,
        ],
      );
      const pullRequest = this.mapPullRequest(prRes.rows[0]);

      let supersededRevisionCount = 0;
      if (params.status === 'open') {
        const supersedeRes = await client.query(
          `
          UPDATE pr_revisions
          SET lifecycle_state = 'superseded'
          WHERE pull_request_id = $1
            AND lifecycle_state = 'active'
            AND head_commit_sha <> $2
          `,
          [pullRequest.id, params.headCommitSha],
        );
        supersededRevisionCount = supersedeRes.rowCount ?? 0;
      } else {
        await client.query(
          `
          UPDATE pr_revisions
          SET lifecycle_state = 'closed'
          WHERE pull_request_id = $1
            AND lifecycle_state = 'active'
          `,
          [pullRequest.id],
        );
      }

      const targetLifecycle: PrRevisionLifecycleState =
        params.status === 'open' ? 'active' : 'closed';

      const revRes = await client.query<PrRevisionRow>(
        `
        INSERT INTO pr_revisions (
          pull_request_id, base_commit_sha, head_commit_sha, lifecycle_state, changed_file_count
        )
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (pull_request_id, base_commit_sha, head_commit_sha) DO UPDATE
          SET lifecycle_state = EXCLUDED.lifecycle_state,
              changed_file_count = EXCLUDED.changed_file_count
        RETURNING *
        `,
        [
          pullRequest.id,
          params.baseCommitSha,
          params.headCommitSha,
          targetLifecycle,
          params.diffs.length,
        ],
      );
      const revision = this.mapRevision(revRes.rows[0]);

      await client.query(
        'DELETE FROM pr_changed_files WHERE pr_revision_id = $1',
        [revision.id],
      );

      const changedFiles: PrChangedFileRecord[] = [];
      for (const diff of params.diffs) {
        const symbols = params.symbolsByFile.get(diff.filePath) ?? [];
        const fileRes = await client.query<PrChangedFileRow>(
          `
          INSERT INTO pr_changed_files (
            pr_revision_id, file_path, previous_path, change_type,
            additions, deletions, hunks, changed_symbols
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb)
          RETURNING *
          `,
          [
            revision.id,
            diff.filePath,
            diff.previousPath,
            diff.changeType,
            diff.additions,
            diff.deletions,
            JSON.stringify(diff.hunks),
            JSON.stringify(symbols),
          ],
        );
        changedFiles.push(this.mapChangedFile(fileRes.rows[0]));
      }

      await client.query('COMMIT');
      return {
        pullRequest,
        revision,
        supersededRevisionCount,
        changedFiles,
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async findPullRequestById(id: string): Promise<PullRequestRecord | null> {
    const res = await this.database.query<PullRequestRow>(
      'SELECT * FROM pull_requests WHERE id = $1',
      [id],
    );
    return res.rows[0] ? this.mapPullRequest(res.rows[0]) : null;
  }

  async listPullRequestsByRepository(
    repositoryId: string,
    limit = 50,
  ): Promise<
    Array<{ pullRequest: PullRequestRecord; latestRevision: PrRevisionRecord | null }>
  > {
    const prsRes = await this.database.query<PullRequestRow>(
      `
      SELECT * FROM pull_requests
      WHERE repository_id = $1
      ORDER BY updated_at DESC
      LIMIT $2
      `,
      [repositoryId, Math.min(Math.max(limit, 1), 100)],
    );

    const results: Array<{
      pullRequest: PullRequestRecord;
      latestRevision: PrRevisionRecord | null;
    }> = [];

    for (const row of prsRes.rows) {
      const revRes = await this.database.query<PrRevisionRow>(
        `
        SELECT * FROM pr_revisions
        WHERE pull_request_id = $1
        ORDER BY created_at DESC
        LIMIT 1
        `,
        [row.id],
      );
      results.push({
        pullRequest: this.mapPullRequest(row),
        latestRevision: revRes.rows[0] ? this.mapRevision(revRes.rows[0]) : null,
      });
    }

    return results;
  }

  async listRevisionsForPullRequest(
    pullRequestId: string,
  ): Promise<PrRevisionRecord[]> {
    const res = await this.database.query<PrRevisionRow>(
      'SELECT * FROM pr_revisions WHERE pull_request_id = $1 ORDER BY created_at ASC',
      [pullRequestId],
    );
    return res.rows.map((r) => this.mapRevision(r));
  }

  async findRevisionById(revisionId: string): Promise<PrRevisionRecord | null> {
    const res = await this.database.query<PrRevisionRow>(
      'SELECT * FROM pr_revisions WHERE id = $1',
      [revisionId],
    );
    return res.rows[0] ? this.mapRevision(res.rows[0]) : null;
  }

  async listChangedFiles(prRevisionId: string): Promise<PrChangedFileRecord[]> {
    const res = await this.database.query<PrChangedFileRow>(
      'SELECT * FROM pr_changed_files WHERE pr_revision_id = $1 ORDER BY file_path ASC',
      [prRevisionId],
    );
    return res.rows.map((r) => this.mapChangedFile(r));
  }

  private mapPullRequest(row: PullRequestRow): PullRequestRecord {
    return {
      id: row.id,
      repositoryId: row.repository_id,
      provider: row.provider,
      externalPrNumber: Number(row.external_pr_number),
      title: row.title,
      description: row.description,
      author: row.author,
      sourceBranch: row.source_branch,
      targetBranch: row.target_branch,
      status: row.status,
      latestHeadSha: row.latest_head_sha,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    };
  }

  private mapRevision(row: PrRevisionRow): PrRevisionRecord {
    return {
      id: row.id,
      pullRequestId: row.pull_request_id,
      baseCommitSha: row.base_commit_sha,
      headCommitSha: row.head_commit_sha,
      lifecycleState: row.lifecycle_state,
      changedFileCount: Number(row.changed_file_count),
      createdAt: new Date(row.created_at),
    };
  }

  private mapChangedFile(row: PrChangedFileRow): PrChangedFileRecord {
    return {
      id: row.id,
      prRevisionId: row.pr_revision_id,
      filePath: row.file_path,
      previousPath: row.previous_path,
      changeType: row.change_type,
      additions: Number(row.additions),
      deletions: Number(row.deletions),
      hunks: row.hunks ?? [],
      changedSymbols: row.changed_symbols ?? [],
    };
  }
}
