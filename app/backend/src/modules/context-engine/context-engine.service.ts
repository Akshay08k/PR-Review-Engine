import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as path from 'node:path';
import { AppEnv } from '../../infrastructure/config/env.schema';
import { AppError } from '../../infrastructure/errors/app.error';
import { GitService } from '../../infrastructure/git/git.service';
import { redactSecrets } from '../../infrastructure/security/secret-redactor';
import { PrChangedFileRecord } from '../pr-integration/git-provider.types';
import { PrIntegrationRepository } from '../pr-integration/pr-integration.repository';
import { RepositoryKnowledgeService } from '../repository-intelligence/knowledge/repository-knowledge.service';
import { RepositoryIntelligenceService } from '../repository-intelligence/repository-intelligence.service';
import { ContextBatchingService } from './context-batching.service';
import {
  deduplicateContextItems,
  estimateTokens,
  selectWithinBudget,
} from './context-budget';
import { ContextEngineRepository } from './context-engine.repository';
import {
  BatchCheckpoint,
  ContextItem,
  ContextQualityTier,
  ContextSessionError,
  PrContextSessionRecord,
  PrepareContextOptions,
  PreparedContextBundle,
} from './context-engine.types';

const GRACEFUL_FAILURE_MESSAGE =
  "We couldn't complete the PR review right now. Our system has recorded the issue, and we're looking into it. Please try again later.";

interface CachedFilePayload {
  filePath: string;
  contentHash: string;
  excerpt: string;
  lineCount: number;
}

@Injectable()
export class ContextEngineService {
  constructor(
    private readonly config: ConfigService<AppEnv, true>,
    private readonly contextRepo: ContextEngineRepository,
    private readonly batching: ContextBatchingService,
    private readonly prRepo: PrIntegrationRepository,
    private readonly repoService: RepositoryIntelligenceService,
    private readonly knowledge: RepositoryKnowledgeService,
    private readonly git: GitService,
  ) {}

  /**
   * Prepares a commit-specific, bounded context bundle for a PR revision.
   * Uses Hybrid Ephemeral-First 3-layer Context Management with checkpoints and cache validation.
   */
  async prepareContextForPrRevision(
    prRevisionId: string,
    options?: PrepareContextOptions,
  ): Promise<PreparedContextBundle> {
    const revision = await this.prRepo.findRevisionById(prRevisionId);
    if (!revision) {
      throw new AppError(
        `PR revision not found: ${prRevisionId}`,
        'PR_REVISION_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }

    const pullRequest = await this.prRepo.findPullRequestById(
      revision.pullRequestId,
    );
    if (!pullRequest) {
      throw new AppError(
        `Pull request not found: ${revision.pullRequestId}`,
        'PULL_REQUEST_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }

    const repository = await this.repoService.getRepositoryOrThrow(
      pullRequest.repositoryId,
    );
    const changedFiles = await this.prRepo.listChangedFiles(revision.id);

    const tokenBudget =
      options?.tokenBudget ??
      this.config.get('CONTEXT_DEFAULT_TOKEN_BUDGET', { infer: true }) ??
      24000;
    const maxBatchFiles =
      options?.maxBatchFiles ??
      this.config.get('CONTEXT_MAX_BATCH_FILES', { infer: true }) ??
      20;
    const maxRetries =
      options?.maxRetries ??
      this.config.get('CONTEXT_MAX_RETRIES', { infer: true }) ??
      3;
    const retentionDays =
      options?.retentionDays ??
      this.config.get('CONTEXT_SESSION_RETENTION_DAYS', { infer: true }) ??
      7;

    const expiresAt = new Date(
      Date.now() + retentionDays * 24 * 60 * 60 * 1000,
    );

    let session = await this.contextRepo.getOrCreateSession({
      prRevisionId: revision.id,
      repositoryId: repository.id,
      headCommitSha: revision.headCommitSha,
      tokenBudget,
      maxRetries,
      expiresAt,
    });

    if (options?.forceRecompute) {
      session = await this.contextRepo.resetSessionForRecompute(
        session.id,
        tokenBudget,
        expiresAt,
      );
    } else if (session.status === 'completed' && session.contextBundle) {
      return session.contextBundle;
    } else if (session.status === 'failed') {
      throw new AppError(
        GRACEFUL_FAILURE_MESSAGE,
        session.lastError?.code ?? 'CONTEXT_PREPARATION_FAILED',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    try {
      await this.knowledge.indexRevision(repository.id, revision.headCommitSha);
      const repoFiles = await this.repoService.listFilesAtRevision(
        repository.id,
        revision.headCommitSha,
      );
      const fileHashByPath = new Map(
        repoFiles.map((f) => [f.filePath, f.contentHash]),
      );
      const allRepoFilePaths = repoFiles.map((f) => f.filePath);

      const batches = this.batching.planBatches(
        changedFiles,
        maxBatchFiles,
        Math.max(500, Math.floor(tokenBudget / 2)),
      );

      const checkpoints: BatchCheckpoint[] = [
        ...session.intermediateCheckpoints,
      ];
      const completedBatchSet = new Set(checkpoints.map((c) => c.batchIndex));

      const allItems: ContextItem[] = [];
      let cacheHits = 0;
      let cacheMisses = 0;

      // Rehydrate items for batches already checkpointed, or process pending batches
      for (const batch of batches) {
        const batchResult = await this.collectBatchItems({
          repositoryId: repository.id,
          rootPath: repository.rootPath,
          headCommitSha: revision.headCommitSha,
          batchFiles: batch.files,
          fileHashByPath,
          allRepoFilePaths,
        });

        allItems.push(...batchResult.items);
        cacheHits += batchResult.cacheHits;
        cacheMisses += batchResult.cacheMisses;

        if (!completedBatchSet.has(batch.batchIndex)) {
          const batchTokens = batchResult.items.reduce(
            (sum, i) => sum + i.estimatedTokens,
            0,
          );
          checkpoints.push({
            batchIndex: batch.batchIndex,
            filePaths: batch.files.map((f) => f.filePath),
            completedAt: new Date().toISOString(),
            itemIds: batchResult.items.map((i) => i.id),
            estimatedTokens: batchTokens,
          });
          completedBatchSet.add(batch.batchIndex);
          await this.contextRepo.saveCheckpoints(
            session.id,
            checkpoints,
            allItems.reduce((sum, i) => sum + i.estimatedTokens, 0),
          );
        }
      }

      // Add PR metadata (explicit, treated as unverified intent)
      if (pullRequest.title || pullRequest.description || changedFiles.length > 0) {
        const changedSummaryLines = changedFiles.slice(0, 40).map((f) => {
          const syms = f.changedSymbols.map((s) => `${s.kind}:${s.name}`).join(', ');
          return `- ${f.filePath} (${f.changeType}, +${f.additions}/-${f.deletions})${syms ? ` [${syms}]` : ''}`;
        });
        const metaParts = [
          `PR #${pullRequest.externalPrNumber}: ${pullRequest.title}`.trim(),
          pullRequest.description?.trim(),
          `Branches: ${pullRequest.sourceBranch} -> ${pullRequest.targetBranch}`,
          changedSummaryLines.length > 0
            ? `Changed files summary:\n${changedSummaryLines.join('\n')}`
            : undefined,
        ].filter((part): part is string => Boolean(part));
        const metaText = metaParts.join('\n');
        allItems.push({
          id: `pr-meta:${pullRequest.id}`,
          sourceType: 'pr_metadata',
          sourceId: pullRequest.id,
          explicitOrInferred: 'explicit',
          retrievalReason: 'Developer-stated PR title, branches, and diff inventory',
          commitSha: revision.headCommitSha,
          reliability: 'unverified_intent',
          priorityScore: 60,
          estimatedTokens: estimateTokens(metaText),
          content: metaText,
        });
      }

      // Add relevant Context History (Layer 3)
      const historyEntries = await this.contextRepo.listHistoryForRepository(
        repository.id,
        3,
      );
      for (const entry of historyEntries) {
        allItems.push({
          id: `history:${entry.id}`,
          sourceType: 'history',
          sourceId: entry.id,
          explicitOrInferred: 'explicit',
          retrievalReason: 'Historical repository context entry',
          commitSha: entry.commitSha,
          reliability: 'medium',
          priorityScore: 50,
          estimatedTokens: estimateTokens(entry.summary),
          content: entry.summary,
        });
      }

      const deduped = deduplicateContextItems(allItems);
      const { selected, totalTokens, droppedCount } = selectWithinBudget(
        deduped,
        tokenBudget,
      );

      const rollover =
        batches.length > 1 || droppedCount > 0
          ? this.batching.buildRolloverState({
              batches,
              completedCheckpoints: checkpoints,
              retainedItems: selected,
            })
          : undefined;

      const { contextQuality, limitations } = this.assessContextQuality({
        selected,
        hasPrDescription: Boolean(pullRequest.description?.trim()),
      });

      const bundle: PreparedContextBundle = {
        sessionId: session.id,
        prRevisionId: revision.id,
        repositoryId: repository.id,
        headCommitSha: revision.headCommitSha,
        contextQuality,
        limitations,
        items: selected,
        checkpoints,
        ...(rollover ? { rollover } : {}),
        stats: {
          totalTokens,
          tokenBudget,
          droppedItemsCount: droppedCount,
          batchCount: batches.length,
          cacheHits,
          cacheMisses,
        },
      };

      await this.contextRepo.markSessionCompleted(
        session.id,
        bundle,
        checkpoints,
      );

      await this.contextRepo.addHistoryEntry({
        repositoryId: repository.id,
        pullRequestId: pullRequest.id,
        commitSha: revision.headCommitSha,
        summary: `Prepared context for PR #${pullRequest.externalPrNumber} (${pullRequest.title}) covering ${changedFiles.length} changed files.`,
        metadata: {
          prRevisionId: revision.id,
          contextQuality,
          totalTokens,
        },
      });

      return bundle;
    } catch (err) {
      const classified = this.classifyFailure(err);
      await this.contextRepo.recordSessionFailure(session.id, classified);
      throw new AppError(
        GRACEFUL_FAILURE_MESSAGE,
        classified.code,
        classified.retryable
          ? HttpStatus.SERVICE_UNAVAILABLE
          : HttpStatus.BAD_REQUEST,
      );
    }
  }

  async getSessionOrThrow(sessionId: string): Promise<PrContextSessionRecord> {
    const session = await this.contextRepo.findSessionById(sessionId);
    if (!session) {
      throw new AppError(
        `Context session not found: ${sessionId}`,
        'CONTEXT_SESSION_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }
    return session;
  }

  async cleanupExpiredSessions(now?: Date): Promise<{ deletedCount: number }> {
    const deletedCount = await this.contextRepo.deleteExpiredSessions(now);
    return { deletedCount };
  }

  async recordHistoryEntry(params: {
    repositoryId: string;
    pullRequestId?: string | null;
    commitSha: string;
    summary: string;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    await this.contextRepo.addHistoryEntry(params);
  }

  private async collectBatchItems(params: {
    repositoryId: string;
    rootPath: string;
    headCommitSha: string;
    batchFiles: PrChangedFileRecord[];
    fileHashByPath: Map<string, string>;
    allRepoFilePaths: string[];
  }): Promise<{
    items: ContextItem[];
    cacheHits: number;
    cacheMisses: number;
  }> {
    const items: ContextItem[] = [];
    let cacheHits = 0;
    let cacheMisses = 0;

    for (const changed of params.batchFiles) {
      const patchContent = changed.hunks
        .map((h) => `${h.header}\n${h.patch}`)
        .join('\n');
      if (patchContent) {
        items.push({
          id: `diff:${params.headCommitSha}:${changed.filePath}`,
          sourceType: 'pr_diff',
          sourceId: changed.id,
          filePath: changed.filePath,
          explicitOrInferred: 'explicit',
          retrievalReason: `PR ${changed.changeType} diff hunk`,
          commitSha: params.headCommitSha,
          reliability: 'high',
          priorityScore: 100,
          estimatedTokens: estimateTokens(patchContent),
          content: patchContent,
        });
      }

      if (changed.changeType !== 'deleted') {
        const fileRes = await this.loadFileViaCache({
          repositoryId: params.repositoryId,
          rootPath: params.rootPath,
          commitSha: params.headCommitSha,
          filePath: changed.filePath,
          contentHash: params.fileHashByPath.get(changed.filePath),
        });
        if (fileRes.cacheHit) {
          cacheHits += 1;
        } else {
          cacheMisses += 1;
        }
        if (fileRes.payload) {
          items.push({
            id: `file:${params.headCommitSha}:${changed.filePath}`,
            sourceType: 'changed_file',
            sourceId: `${changed.filePath}@${params.headCommitSha}`,
            filePath: changed.filePath,
            startLine: 1,
            endLine: fileRes.payload.lineCount,
            explicitOrInferred: 'explicit',
            retrievalReason: 'Full changed file content around diff',
            commitSha: params.headCommitSha,
            reliability: 'high',
            priorityScore: 90,
            estimatedTokens: estimateTokens(fileRes.payload.excerpt),
            content: fileRes.payload.excerpt,
          });
        }

        // Traversals: related callees/imports
        const traversal = await this.knowledge.traverseRelatedFiles(
          params.repositoryId,
          params.headCommitSha,
          changed.filePath,
          1,
          15,
        );
        for (const edge of traversal.edges) {
          const relatedFile = await this.loadFileViaCache({
            repositoryId: params.repositoryId,
            rootPath: params.rootPath,
            commitSha: params.headCommitSha,
            filePath: edge.toFilePath,
            contentHash: params.fileHashByPath.get(edge.toFilePath),
          });
          if (relatedFile.cacheHit) {
            cacheHits += 1;
          } else {
            cacheMisses += 1;
          }
          if (relatedFile.payload) {
            items.push({
              id: `callee:${params.headCommitSha}:${edge.toFilePath}`,
              sourceType: 'callee',
              sourceId: `${edge.fromFilePath}->${edge.toFilePath}`,
              filePath: edge.toFilePath,
              startLine: 1,
              endLine: relatedFile.payload.lineCount,
              explicitOrInferred: 'explicit',
              retrievalReason: `Referenced via ${edge.reason} (${edge.symbolOrSource}) from ${edge.fromFilePath}`,
              commitSha: params.headCommitSha,
              reliability: 'high',
              priorityScore: 70,
              estimatedTokens: estimateTokens(relatedFile.payload.excerpt),
              content: relatedFile.payload.excerpt,
            });
          }
        }
      }

      // Callers of changed symbols
      for (const sym of changed.changedSymbols) {
        const callers = await this.knowledge.findCallers(
          params.repositoryId,
          params.headCommitSha,
          sym.name,
          10,
        );
        for (const caller of callers) {
          if (caller.sourceFilePath === changed.filePath) {
            continue;
          }
          const callerFile = await this.loadFileViaCache({
            repositoryId: params.repositoryId,
            rootPath: params.rootPath,
            commitSha: params.headCommitSha,
            filePath: caller.sourceFilePath,
            contentHash: params.fileHashByPath.get(caller.sourceFilePath),
          });
          if (callerFile.cacheHit) {
            cacheHits += 1;
          } else {
            cacheMisses += 1;
          }
          if (callerFile.payload) {
            items.push({
              id: `caller:${params.headCommitSha}:${caller.sourceFilePath}:${caller.line}:${sym.name}`,
              sourceType: 'caller',
              sourceId: caller.id,
              filePath: caller.sourceFilePath,
              startLine: caller.line,
              endLine: caller.line,
              explicitOrInferred: caller.targetSymbol ? 'explicit' : 'inferred',
              retrievalReason: `Calls or references changed symbol ${sym.name}`,
              commitSha: params.headCommitSha,
              reliability: caller.targetSymbol ? 'high' : 'medium',
              priorityScore: 75,
              estimatedTokens: estimateTokens(callerFile.payload.excerpt),
              content: callerFile.payload.excerpt,
            });
          }
        }
      }

      // Related test discovery
      const testPaths = this.findMatchingTestPaths(
        changed.filePath,
        params.allRepoFilePaths,
      );
      for (const testPath of testPaths) {
        const testFile = await this.loadFileViaCache({
          repositoryId: params.repositoryId,
          rootPath: params.rootPath,
          commitSha: params.headCommitSha,
          filePath: testPath,
          contentHash: params.fileHashByPath.get(testPath),
        });
        if (testFile.cacheHit) {
          cacheHits += 1;
        } else {
          cacheMisses += 1;
        }
        if (testFile.payload) {
          items.push({
            id: `test:${params.headCommitSha}:${testPath}`,
            sourceType: 'related_test',
            sourceId: `${testPath}@${params.headCommitSha}`,
            filePath: testPath,
            startLine: 1,
            endLine: testFile.payload.lineCount,
            explicitOrInferred: 'inferred',
            retrievalReason: `Test file matching ${changed.filePath}`,
            commitSha: params.headCommitSha,
            reliability: 'medium',
            priorityScore: 80,
            estimatedTokens: estimateTokens(testFile.payload.excerpt),
            content: testFile.payload.excerpt,
          });
        }
      }
    }

    return { items, cacheHits, cacheMisses };
  }

  private async loadFileViaCache(params: {
    repositoryId: string;
    rootPath: string;
    commitSha: string;
    filePath: string;
    contentHash?: string;
  }): Promise<{ cacheHit: boolean; payload: CachedFilePayload | null }> {
    const cacheKind = 'file_context_v1';
    if (params.contentHash) {
      const cached = await this.contextRepo.getFreshCacheEntry<CachedFilePayload>(
        params.repositoryId,
        params.filePath,
        params.contentHash,
        cacheKind,
      );
      if (cached) {
        return { cacheHit: true, payload: cached.payload };
      }
    }

    try {
      const buf = await this.git.readFileAtRevision(
        params.rootPath,
        params.commitSha,
        params.filePath,
      );
      const rawText = buf.toString('utf8');
      const fullText = redactSecrets(rawText).redactedText;
      const excerpt = fullText.slice(0, 8000);
      const lineCount = fullText.split(/\r?\n/).length;
      const payload: CachedFilePayload = {
        filePath: params.filePath,
        contentHash: params.contentHash ?? '',
        excerpt,
        lineCount,
      };

      if (params.contentHash) {
        await this.contextRepo.upsertCacheEntry({
          repositoryId: params.repositoryId,
          filePath: params.filePath,
          contentHash: params.contentHash,
          revisionSha: params.commitSha,
          cacheKind,
          payload,
        });
      }

      return { cacheHit: false, payload };
    } catch {
      return { cacheHit: false, payload: null };
    }
  }

  private findMatchingTestPaths(
    changedFilePath: string,
    allPaths: string[],
  ): string[] {
    const baseName = path.posix
      .basename(changedFilePath)
      .replace(/\.[^.]+$/, '')
      .toLowerCase();
    if (!baseName || baseName === 'index') {
      return [];
    }

    return allPaths
      .filter((p) => {
        if (p === changedFilePath) return false;
        const lower = p.toLowerCase();
        const looksLikeTest =
          lower.includes('.spec.') ||
          lower.includes('.test.') ||
          lower.includes('/test/') ||
          lower.includes('/tests/') ||
          lower.endsWith('tests.cs') ||
          lower.startsWith('test_');
        return looksLikeTest && lower.includes(baseName);
      })
      .slice(0, 5);
  }

  private assessContextQuality(params: {
    selected: ContextItem[];
    hasPrDescription: boolean;
  }): { contextQuality: ContextQualityTier; limitations: string[] } {
    const limitations: string[] = [
      'No linked work item, acceptance criteria, or external business specification was supplied.',
    ];

    const hasTests = params.selected.some(
      (i) => i.sourceType === 'related_test',
    );
    const hasSurrounding = params.selected.some(
      (i) => i.sourceType === 'caller' || i.sourceType === 'callee',
    );

    if (!hasTests) {
      limitations.push('No matching test files were discovered for the changed files.');
    }
    if (!params.hasPrDescription) {
      limitations.push('PR description was empty.');
    }

    const contextQuality: ContextQualityTier =
      hasTests && hasSurrounding && params.hasPrDescription
        ? 'limited'
        : hasSurrounding || hasTests
          ? 'limited'
          : 'minimal';

    return { contextQuality, limitations };
  }

  private classifyFailure(err: unknown): ContextSessionError {
    if (err instanceof AppError) {
      const retryable = err.statusCode >= 500;
      return {
        code: err.code,
        message: err.message,
        userMessage: GRACEFUL_FAILURE_MESSAGE,
        retryable,
        failedAt: new Date().toISOString(),
      };
    }

    const message = err instanceof Error ? err.message : 'Unknown error';
    return {
      code: 'CONTEXT_PREPARATION_ERROR',
      message,
      userMessage: GRACEFUL_FAILURE_MESSAGE,
      retryable: true,
      failedAt: new Date().toISOString(),
    };
  }
}
