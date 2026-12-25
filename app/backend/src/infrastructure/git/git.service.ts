import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { AppEnv } from '../config/env.schema';
import { AppError } from '../errors/app.error';
import {
  assertSafeGitRef,
  assertSafeRepoRelativePath,
  assertSafeRepositoryRoot,
} from '../security/path-sanitizer';
import { GitFileDiff, parseUnifiedDiff } from './diff-parser';

const execFileAsync = promisify(execFile);
const MAX_BUFFER_BYTES = 20 * 1024 * 1024;

export interface GitRevisionInfo {
  commitSha: string;
  branchName: string | null;
  commitMessage: string;
  committedAt: Date | null;
}

export interface GitTreeEntry {
  mode: string;
  objectType: 'blob' | 'commit';
  objectSha: string;
  sizeBytes: number;
  filePath: string;
}

/**
 * Safe read-only Git CLI wrapper using execFile without shell interpolation.
 */
@Injectable()
export class GitService {
  constructor(
    @Optional() private readonly config?: ConfigService<AppEnv, true>,
  ) {}

  /**
   * Checks whether the given directory is inside a valid Git work tree or bare repo.
   */
  async isGitRepository(repoPath: string): Promise<boolean> {
    try {
      const safePath = this.validateRepoPath(repoPath);
      const { stdout } = await this.runGit(safePath, [
        'rev-parse',
        '--is-inside-work-tree',
      ]);
      return stdout.toString('utf8').trim() === 'true';
    } catch {
      return false;
    }
  }

  /**
   * Lists local branch names for a repository.
   */
  async listBranches(repoPath: string): Promise<string[]> {
    const { stdout } = await this.runGit(repoPath, [
      'for-each-ref',
      '--format=%(refname:short)',
      'refs/heads',
    ]);
    return stdout
      .toString('utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  }

  /**
   * Resolves a Git ref (branch, tag, or SHA) to its full commit metadata.
   */
  async resolveRevision(
    repoPath: string,
    ref = 'HEAD',
  ): Promise<GitRevisionInfo> {
    const safeRef = assertSafeGitRef(ref);
    const { stdout: shaBuf } = await this.runGit(repoPath, [
      'rev-parse',
      '--verify',
      `${safeRef}^{commit}`,
    ]);
    const commitSha = shaBuf.toString('utf8').trim();

    const { stdout: metaBuf } = await this.runGit(repoPath, [
      'show',
      '-s',
      '--format=%s%n%cI',
      commitSha,
    ]);
    const [commitMessage = '', committedAtRaw = ''] = metaBuf
      .toString('utf8')
      .split(/\r?\n/);

    let branchName: string | null = null;
    if (ref === 'HEAD') {
      try {
        const { stdout: headBranch } = await this.runGit(repoPath, [
          'rev-parse',
          '--abbrev-ref',
          'HEAD',
        ]);
        const trimmed = headBranch.toString('utf8').trim();
        branchName = trimmed && trimmed !== 'HEAD' ? trimmed : null;
      } catch {
        branchName = null;
      }
    } else if (!/^[0-9a-f]{7,64}$/i.test(ref)) {
      branchName = ref;
    }

    const committedAt = committedAtRaw ? new Date(committedAtRaw) : null;

    return {
      commitSha,
      branchName,
      commitMessage,
      committedAt:
        committedAt && !Number.isNaN(committedAt.getTime()) ? committedAt : null,
    };
  }

  /**
   * Lists all tracked blob entries at the given commit SHA without mutating the working tree.
   */
  async listTrackedFiles(
    repoPath: string,
    commitSha: string,
  ): Promise<GitTreeEntry[]> {
    const safeSha = assertSafeGitRef(commitSha);
    const { stdout } = await this.runGit(repoPath, [
      'ls-tree',
      '-r',
      '-z',
      '-l',
      safeSha,
    ]);

    const entries: GitTreeEntry[] = [];
    const records = stdout.toString('utf8').split('\0');

    for (const record of records) {
      if (!record) {
        continue;
      }
      const tabIndex = record.indexOf('\t');
      if (tabIndex === -1) {
        continue;
      }
      const header = record.slice(0, tabIndex).trim();
      const filePath = record.slice(tabIndex + 1);
      const parts = header.split(/\s+/);
      if (parts.length < 4) {
        continue;
      }
      const [mode, objectType, objectSha, sizeStr] = parts;
      if (objectType !== 'blob') {
        continue;
      }
      const sizeBytes = sizeStr === '-' ? 0 : Number(sizeStr);
      entries.push({
        mode,
        objectType: 'blob',
        objectSha,
        sizeBytes: Number.isNaN(sizeBytes) ? 0 : sizeBytes,
        filePath,
      });
    }

    return entries;
  }

  /**
   * Reads the raw file bytes at a specific commit SHA.
   */
  async readFileAtRevision(
    repoPath: string,
    commitSha: string,
    filePath: string,
  ): Promise<Buffer> {
    const safeSha = assertSafeGitRef(commitSha);
    const safeFilePath = assertSafeRepoRelativePath(filePath);
    const { stdout } = await this.runGit(repoPath, [
      'cat-file',
      '-p',
      `${safeSha}:${safeFilePath}`,
    ]);
    return stdout;
  }

  /**
   * Extracts structured unified diffs between baseSha and headSha using two-dot diff.
   */
  async diffRevisions(
    repoPath: string,
    baseSha: string,
    headSha: string,
  ): Promise<GitFileDiff[]> {
    const safeBase = assertSafeGitRef(baseSha);
    const safeHead = assertSafeGitRef(headSha);
    const { stdout } = await this.runGit(repoPath, [
      'diff',
      '--unified=3',
      '--find-renames',
      '--no-color',
      `${safeBase}..${safeHead}`,
      '--',
    ]);
    return parseUnifiedDiff(stdout.toString('utf8'));
  }

  private validateRepoPath(repoPath: string): string {
    const allowedRoots = this.config?.get('ALLOWED_REPO_ROOTS', {
      infer: true,
    });
    return assertSafeRepositoryRoot(repoPath, allowedRoots);
  }

  private async runGit(
    repoPath: string,
    args: string[],
  ): Promise<{ stdout: Buffer; stderr: Buffer }> {
    const safePath = this.validateRepoPath(repoPath);
    try {
      return await execFileAsync('git', ['-C', safePath, ...args], {
        encoding: 'buffer',
        maxBuffer: MAX_BUFFER_BYTES,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Git command execution failed';
      throw new AppError(
        `Git operation failed: ${message}`,
        'GIT_COMMAND_FAILED',
        HttpStatus.BAD_REQUEST,
      );
    }
  }
}
