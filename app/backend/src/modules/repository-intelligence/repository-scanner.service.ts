import { HttpStatus, Injectable } from '@nestjs/common';
import * as path from 'node:path';
import { AppError } from '../../infrastructure/errors/app.error';
import { GitRevisionInfo, GitService } from '../../infrastructure/git/git.service';
import { hashContent } from './content-hasher';
import { ScannedFileMetadata } from './repository-intelligence.types';

export interface ScannedRepositorySnapshot {
  revision: GitRevisionInfo;
  files: ScannedFileMetadata[];
}

@Injectable()
export class RepositoryScannerService {
  constructor(private readonly git: GitService) {}

  /**
   * Scans tracked files at a specific Git ref/commit without mutating the working tree.
   */
  async scanAtRevision(
    rootPath: string,
    ref = 'HEAD',
  ): Promise<ScannedRepositorySnapshot> {
    const isRepo = await this.git.isGitRepository(rootPath);
    if (!isRepo) {
      throw new AppError(
        `Path is not a valid Git repository: ${rootPath}`,
        'INVALID_GIT_REPOSITORY',
        HttpStatus.BAD_REQUEST,
      );
    }

    const revision = await this.git.resolveRevision(rootPath, ref);
    const entries = await this.git.listTrackedFiles(rootPath, revision.commitSha);

    const files: ScannedFileMetadata[] = [];
    for (const entry of entries) {
      const content = await this.git.readFileAtRevision(
        rootPath,
        revision.commitSha,
        entry.filePath,
      );
      const extension = path.posix.extname(entry.filePath).toLowerCase();
      files.push({
        filePath: entry.filePath,
        extension,
        sizeBytes: content.byteLength,
        contentHash: hashContent(content),
        status: 'tracked',
      });
    }

    return { revision, files };
  }
}
