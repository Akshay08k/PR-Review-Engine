import { HttpStatus, Injectable } from '@nestjs/common';
import { AppError } from '../../infrastructure/errors/app.error';
import { GitService } from '../../infrastructure/git/git.service';
import { RepositoryIntelligenceRepository } from './repository-intelligence.repository';
import { RepositoryScannerService } from './repository-scanner.service';
import {
  RegisterRepositoryInput,
  RepositoryFileRecord,
  RepositoryRecord,
  RepositoryRevisionRecord,
  ScanRepositoryResult,
} from './repository-intelligence.types';

@Injectable()
export class RepositoryIntelligenceService {
  constructor(
    private readonly repository: RepositoryIntelligenceRepository,
    private readonly scanner: RepositoryScannerService,
    private readonly git: GitService,
  ) {}

  async registerRepository(
    input: RegisterRepositoryInput,
  ): Promise<RepositoryRecord> {
    const isRepo = await this.git.isGitRepository(input.rootPath);
    if (!isRepo) {
      throw new AppError(
        `Path is not a valid Git repository: ${input.rootPath}`,
        'INVALID_GIT_REPOSITORY',
        HttpStatus.BAD_REQUEST,
      );
    }
    return this.repository.registerRepository(input);
  }

  async listRepositories(): Promise<RepositoryRecord[]> {
    return this.repository.listRepositories();
  }

  async listRevisions(
    repositoryId: string,
  ): Promise<RepositoryRevisionRecord[]> {
    await this.getRepositoryOrThrow(repositoryId);
    return this.repository.listRevisionsForRepository(repositoryId);
  }

  async getRepositoryOrThrow(id: string): Promise<RepositoryRecord> {
    const repo = await this.repository.findRepositoryById(id);
    if (!repo) {
      throw new AppError(
        `Repository not found: ${id}`,
        'REPOSITORY_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }
    return repo;
  }

  async scanRepository(
    repositoryId: string,
    ref = 'HEAD',
  ): Promise<ScanRepositoryResult> {
    const repo = await this.getRepositoryOrThrow(repositoryId);
    const snapshot = await this.scanner.scanAtRevision(repo.rootPath, ref);
    const saved = await this.repository.saveScanResult(
      repo.id,
      snapshot.revision,
      snapshot.files,
    );

    return {
      repository: repo,
      revision: saved.revision,
      alreadyScanned: saved.alreadyScanned,
      files: saved.files,
    };
  }

  async listFilesAtRevision(
    repositoryId: string,
    commitSha: string,
  ): Promise<RepositoryFileRecord[]> {
    await this.getRepositoryOrThrow(repositoryId);
    const revision = await this.repository.findRevision(repositoryId, commitSha);
    if (!revision) {
      throw new AppError(
        `Revision not found: ${commitSha}`,
        'REVISION_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }
    return this.repository.listFilesForRevision(revision.id);
  }
}
