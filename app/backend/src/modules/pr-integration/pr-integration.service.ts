import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppEnv } from '../../infrastructure/config/env.schema';
import { AppError } from '../../infrastructure/errors/app.error';
import { GitService } from '../../infrastructure/git/git.service';
import { RepositoryIntelligenceService } from '../repository-intelligence/repository-intelligence.service';
import {
  GitProviderAdapter,
  IngestPullRequestInput,
  IngestPullRequestResult,
  PrChangedFileRecord,
  PrRevisionRecord,
  PrStatus,
  PullRequestRecord,
} from './git-provider.types';
import { GitHubProviderAdapter } from './github.provider';
import { PrIntegrationRepository } from './pr-integration.repository';
import { PrSymbolMapper } from './pr-symbol-mapper';

@Injectable()
export class PrIntegrationService {
  private readonly providers: Map<string, GitProviderAdapter>;

  constructor(
    private readonly config: ConfigService<AppEnv, true>,
    private readonly repoService: RepositoryIntelligenceService,
    private readonly git: GitService,
    private readonly symbolMapper: PrSymbolMapper,
    private readonly prRepo: PrIntegrationRepository,
    githubProvider: GitHubProviderAdapter,
  ) {
    this.providers = new Map([[githubProvider.providerName, githubProvider]]);
  }

  /**
   * Ingests a PR revision from a registered repository by resolving base/head refs,
   * extracting unified diffs via Git CLI, mapping changed symbols, and updating lifecycle state.
   */
  async ingestPullRequest(
    input: IngestPullRequestInput,
  ): Promise<IngestPullRequestResult> {
    const repository = await this.repoService.getRepositoryOrThrow(
      input.repositoryId,
    );

    const baseRev = await this.git.resolveRevision(
      repository.rootPath,
      input.baseRef,
    );
    const headRev = await this.git.resolveRevision(
      repository.rootPath,
      input.headRef,
    );

    const diffs = await this.git.diffRevisions(
      repository.rootPath,
      baseRev.commitSha,
      headRev.commitSha,
    );

    const symbolsByFile = await this.symbolMapper.mapChangedSymbols(
      repository.id,
      repository.rootPath,
      baseRev.commitSha,
      headRev.commitSha,
      diffs,
    );

    return this.prRepo.upsertPullRequestAndRevision({
      repositoryId: repository.id,
      provider: input.provider ?? 'local',
      externalPrNumber: input.externalPrNumber,
      title: input.title,
      description: input.description ?? '',
      author: input.author,
      sourceBranch: input.sourceBranch,
      targetBranch: input.targetBranch,
      baseCommitSha: baseRev.commitSha,
      headCommitSha: headRev.commitSha,
      status: input.status ?? 'open',
      diffs,
      symbolsByFile,
    });
  }

  /**
   * Handles an incoming Git provider webhook (e.g. GitHub pull_request),
   * verifying signature when configured and ingesting the normalized PR event.
   */
  async handleWebhook(params: {
    provider: 'github';
    headers: Record<string, string | string[] | undefined>;
    rawBody: Buffer;
    payload: unknown;
  }): Promise<{ ignored: boolean; result?: IngestPullRequestResult }> {
    const adapter = this.providers.get(params.provider);
    if (!adapter) {
      throw new AppError(
        `Unsupported Git provider: ${params.provider}`,
        'UNSUPPORTED_GIT_PROVIDER',
        HttpStatus.BAD_REQUEST,
      );
    }

    const secret = this.config.get('GITHUB_WEBHOOK_SECRET', { infer: true });
    if (secret) {
      const valid = adapter.verifyWebhookSignature(
        params.rawBody,
        params.headers,
        secret,
      );
      if (!valid) {
        throw new AppError(
          'Invalid webhook signature',
          'INVALID_WEBHOOK_SIGNATURE',
          HttpStatus.UNAUTHORIZED,
        );
      }
    }

    const event = adapter.parsePullRequestWebhook(params.headers, params.payload);
    if (!event) {
      return { ignored: true };
    }

    const repos = await this.repoService.listRepositories();
    const matchedRepo = repos.find(
      (r) =>
        r.name === event.repositoryName ||
        r.name === event.repositoryFullName,
    );
    if (!matchedRepo) {
      throw new AppError(
        `No registered repository matches ${event.repositoryFullName}`,
        'REPOSITORY_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }

    const status: PrStatus =
      event.action === 'merged'
        ? 'merged'
        : event.action === 'closed'
          ? 'closed'
          : 'open';

    const result = await this.ingestPullRequest({
      repositoryId: matchedRepo.id,
      provider: event.provider,
      externalPrNumber: event.externalPrNumber,
      title: event.title,
      description: event.description,
      author: event.author,
      sourceBranch: event.sourceBranch,
      targetBranch: event.targetBranch,
      baseRef: event.baseCommitSha,
      headRef: event.headCommitSha,
      status,
    });

    return { ignored: false, result };
  }

  async getPullRequestWithRevisions(id: string): Promise<{
    pullRequest: PullRequestRecord;
    revisions: PrRevisionRecord[];
  }> {
    const pullRequest = await this.prRepo.findPullRequestById(id);
    if (!pullRequest) {
      throw new AppError(
        `Pull request not found: ${id}`,
        'PULL_REQUEST_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }
    const revisions = await this.prRepo.listRevisionsForPullRequest(id);
    return { pullRequest, revisions };
  }

  async listPullRequestsForRepository(repositoryId: string): Promise<
    Array<{ pullRequest: PullRequestRecord; latestRevision: PrRevisionRecord | null }>
  > {
    await this.repoService.getRepositoryOrThrow(repositoryId);
    return this.prRepo.listPullRequestsByRepository(repositoryId);
  }

  async getChangedFiles(revisionId: string): Promise<PrChangedFileRecord[]> {
    const revision = await this.prRepo.findRevisionById(revisionId);
    if (!revision) {
      throw new AppError(
        `PR revision not found: ${revisionId}`,
        'PR_REVISION_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }
    return this.prRepo.listChangedFiles(revisionId);
  }
}
