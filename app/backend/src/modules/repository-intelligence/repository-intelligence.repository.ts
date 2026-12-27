import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { GitRevisionInfo } from '../../infrastructure/git/git.service';
import { DEFAULT_TENANT_ID } from '../../infrastructure/security/security.types';
import {
  RegisterRepositoryInput,
  RepositoryFileRecord,
  RepositoryRecord,
  RepositoryRevisionRecord,
  ScannedFileMetadata,
} from './repository-intelligence.types';

interface RepositoryRow {
  id: string;
  tenant_id: string;
  name: string;
  root_path: string;
  default_branch: string | null;
  created_at: Date;
  updated_at: Date;
}

interface RevisionRow {
  id: string;
  repository_id: string;
  commit_sha: string;
  branch_name: string | null;
  commit_message: string | null;
  committed_at: Date | null;
  scanned_at: Date;
  indexed_at?: Date | null;
  file_count: number;
}

interface FileRow {
  id: string;
  revision_id: string;
  repository_id: string;
  file_path: string;
  extension: string;
  size_bytes: string | number;
  content_hash: string;
  status: string;
}

@Injectable()
export class RepositoryIntelligenceRepository {
  constructor(private readonly database: DatabaseService) {}

  async registerRepository(
    input: RegisterRepositoryInput,
  ): Promise<RepositoryRecord> {
    const tenantId = input.tenantId ?? DEFAULT_TENANT_ID;
    const res = await this.database.query<RepositoryRow>(
      `
      INSERT INTO repositories (tenant_id, name, root_path, default_branch)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (root_path) DO UPDATE
        SET name = EXCLUDED.name,
            default_branch = COALESCE(EXCLUDED.default_branch, repositories.default_branch),
            updated_at = NOW()
      RETURNING *
      `,
      [tenantId, input.name, input.rootPath, input.defaultBranch ?? null],
    );
    return this.mapRepository(res.rows[0]);
  }

  async findRepositoryById(id: string): Promise<RepositoryRecord | null> {
    const res = await this.database.query<RepositoryRow>(
      'SELECT * FROM repositories WHERE id = $1',
      [id],
    );
    return res.rows[0] ? this.mapRepository(res.rows[0]) : null;
  }

  async listRepositories(tenantId?: string): Promise<RepositoryRecord[]> {
    const res = tenantId
      ? await this.database.query<RepositoryRow>(
          'SELECT * FROM repositories WHERE tenant_id = $1 ORDER BY created_at DESC',
          [tenantId],
        )
      : await this.database.query<RepositoryRow>(
          'SELECT * FROM repositories ORDER BY created_at DESC',
        );
    return res.rows.map((row) => this.mapRepository(row));
  }

  async listRevisionsForRepository(
    repositoryId: string,
    limit = 20,
  ): Promise<RepositoryRevisionRecord[]> {
    const res = await this.database.query<RevisionRow>(
      `
      SELECT * FROM repository_revisions
      WHERE repository_id = $1
      ORDER BY scanned_at DESC
      LIMIT $2
      `,
      [repositoryId, Math.min(Math.max(limit, 1), 100)],
    );
    return res.rows.map((row) => this.mapRevision(row));
  }

  async findRevision(
    repositoryId: string,
    commitSha: string,
  ): Promise<RepositoryRevisionRecord | null> {
    const res = await this.database.query<RevisionRow>(
      'SELECT * FROM repository_revisions WHERE repository_id = $1 AND commit_sha = $2',
      [repositoryId, commitSha],
    );
    return res.rows[0] ? this.mapRevision(res.rows[0]) : null;
  }

  async listFilesForRevision(
    revisionId: string,
  ): Promise<RepositoryFileRecord[]> {
    const res = await this.database.query<FileRow>(
      'SELECT * FROM repository_files WHERE revision_id = $1 ORDER BY file_path ASC',
      [revisionId],
    );
    return res.rows.map((row) => this.mapFile(row));
  }

  /**
   * Saves a scanned revision and its file inventory idempotently.
   * If the exact commit SHA was already scanned with matching file hashes, no duplicate rows are created.
   */
  async saveScanResult(
    repositoryId: string,
    revisionInfo: GitRevisionInfo,
    files: ScannedFileMetadata[],
  ): Promise<{
    revision: RepositoryRevisionRecord;
    files: RepositoryFileRecord[];
    alreadyScanned: boolean;
  }> {
    const existingRevision = await this.findRevision(
      repositoryId,
      revisionInfo.commitSha,
    );
    if (existingRevision) {
      const existingFiles = await this.listFilesForRevision(existingRevision.id);
      if (this.hasMatchingInventory(existingFiles, files)) {
        return {
          revision: existingRevision,
          files: existingFiles,
          alreadyScanned: true,
        };
      }
    }

    const client = await this.database.getPool().connect();
    try {
      await client.query('BEGIN');

      const revRes = await client.query<RevisionRow>(
        `
        INSERT INTO repository_revisions (
          repository_id, commit_sha, branch_name, commit_message, committed_at, file_count
        )
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (repository_id, commit_sha) DO UPDATE
          SET branch_name = COALESCE(EXCLUDED.branch_name, repository_revisions.branch_name),
              commit_message = EXCLUDED.commit_message,
              committed_at = EXCLUDED.committed_at,
              scanned_at = NOW(),
              file_count = EXCLUDED.file_count
        RETURNING *
        `,
        [
          repositoryId,
          revisionInfo.commitSha,
          revisionInfo.branchName,
          revisionInfo.commitMessage,
          revisionInfo.committedAt,
          files.length,
        ],
      );
      const revision = this.mapRevision(revRes.rows[0]);

      await client.query(
        'DELETE FROM repository_files WHERE revision_id = $1',
        [revision.id],
      );

      const savedFiles: RepositoryFileRecord[] = [];
      for (const file of files) {
        const fileRes = await client.query<FileRow>(
          `
          INSERT INTO repository_files (
            revision_id, repository_id, file_path, extension, size_bytes, content_hash, status
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7)
          RETURNING *
          `,
          [
            revision.id,
            repositoryId,
            file.filePath,
            file.extension,
            file.sizeBytes,
            file.contentHash,
            file.status,
          ],
        );
        savedFiles.push(this.mapFile(fileRes.rows[0]));
      }

      await client.query('COMMIT');
      return { revision, files: savedFiles, alreadyScanned: false };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  private hasMatchingInventory(
    existing: RepositoryFileRecord[],
    incoming: ScannedFileMetadata[],
  ): boolean {
    if (existing.length !== incoming.length) {
      return false;
    }
    const existingByPath = new Map(
      existing.map((f) => [f.filePath, f.contentHash]),
    );
    for (const file of incoming) {
      if (existingByPath.get(file.filePath) !== file.contentHash) {
        return false;
      }
    }
    return true;
  }

  private mapRepository(row: RepositoryRow): RepositoryRecord {
    return {
      id: row.id,
      tenantId: row.tenant_id ?? DEFAULT_TENANT_ID,
      name: row.name,
      rootPath: row.root_path,
      defaultBranch: row.default_branch,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    };
  }

  private mapRevision(row: RevisionRow): RepositoryRevisionRecord {
    return {
      id: row.id,
      repositoryId: row.repository_id,
      commitSha: row.commit_sha,
      branchName: row.branch_name,
      commitMessage: row.commit_message,
      committedAt: row.committed_at ? new Date(row.committed_at) : null,
      scannedAt: new Date(row.scanned_at),
      indexedAt: row.indexed_at ? new Date(row.indexed_at) : null,
      fileCount: Number(row.file_count),
    };
  }

  private mapFile(row: FileRow): RepositoryFileRecord {
    return {
      id: row.id,
      revisionId: row.revision_id,
      repositoryId: row.repository_id,
      filePath: row.file_path,
      extension: row.extension,
      sizeBytes: Number(row.size_bytes),
      contentHash: row.content_hash,
      status: row.status,
    };
  }
}
