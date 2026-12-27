import { HttpStatus, Injectable } from '@nestjs/common';
import * as path from 'node:path';
import { AppError } from '../../infrastructure/errors/app.error';
import { PrIntegrationRepository } from '../pr-integration/pr-integration.repository';
import {
  IndexedImportRecord,
  IndexedReferenceRecord,
  IndexedSymbolRecord,
} from '../repository-intelligence/knowledge/knowledge.types';
import { RepositoryKnowledgeService } from '../repository-intelligence/knowledge/repository-knowledge.service';
import { RepositoryIntelligenceService } from '../repository-intelligence/repository-intelligence.service';
import {
  AnalyzeChangesInput,
  ImpactAnalysisReport,
  ImpactedItem,
  ImpactEvidence,
  ImpactReasonType,
} from './impact-analysis.types';
import {
  buildImpactExplanation,
  extractComponentName,
  extractDomainFileTokens,
  isCallerLinkedToChangedFiles,
  isGenericIdentifier,
  isTestFilePath,
  scoreImpactCandidate,
} from './impact-ranker';

interface CandidateState {
  filePath: string;
  distance: number;
  reasons: Set<ImpactReasonType>;
  evidence: ImpactEvidence[];
}

@Injectable()
export class ImpactAnalysisService {
  constructor(
    private readonly repoService: RepositoryIntelligenceService,
    private readonly knowledge: RepositoryKnowledgeService,
    private readonly prRepo: PrIntegrationRepository,
  ) {}

  /**
   * Analyzes the impact of a PR revision by consuming Repository Intelligence
   * without duplicating repository indexes.
   */
  async analyzePrRevision(
    prRevisionId: string,
    options?: { maxDepth?: number; maxImpactedFiles?: number },
  ): Promise<ImpactAnalysisReport> {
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

    const changedFiles = await this.prRepo.listChangedFiles(revision.id);
    const changedFilePaths = changedFiles.map((f) => f.filePath);
    const changedSymbolNames = Array.from(
      new Set(
        changedFiles.flatMap((f) => f.changedSymbols.map((s) => s.name)),
      ),
    );

    return this.analyzeChanges(
      {
        repositoryId: pullRequest.repositoryId,
        commitSha: revision.headCommitSha,
        changedFilePaths,
        changedSymbolNames,
        maxDepth: options?.maxDepth,
        maxImpactedFiles: options?.maxImpactedFiles,
      },
      revision.id,
    );
  }

  /**
   * Identifies, ranks, and explains potentially affected files, tests, and components
   * for a set of changed files and symbols at a specific repository commit.
   */
  async analyzeChanges(
    input: AnalyzeChangesInput,
    prRevisionId?: string,
  ): Promise<ImpactAnalysisReport> {
    const maxDepth = Math.min(Math.max(input.maxDepth ?? 2, 1), 4);
    const maxImpactedFiles = Math.min(
      Math.max(input.maxImpactedFiles ?? 100, 1),
      500,
    );

    await this.repoService.getRepositoryOrThrow(input.repositoryId);
    await this.knowledge.indexRevision(input.repositoryId, input.commitSha);

    const changedFileSet = new Set(input.changedFilePaths);
    const allIndexedSymbols = await this.knowledge.searchSymbols(
      input.repositoryId,
      input.commitSha,
      '',
      undefined,
      500,
    );
    const changedFileSymbols: IndexedSymbolRecord[] = allIndexedSymbols.filter(
      (sym) => changedFileSet.has(sym.filePath),
    );
    const symbolMetaByName = new Map<string, IndexedSymbolRecord>();
    const changedContainerSymbols = new Set<string>();
    const changedDomainTokens = new Set<string>();

    for (const sym of changedFileSymbols) {
      symbolMetaByName.set(sym.name, sym);
      if (
        (sym.kind === 'class' || sym.kind === 'interface' || sym.kind === 'type') &&
        !isGenericIdentifier(sym.name)
      ) {
        changedContainerSymbols.add(sym.name.toLowerCase());
        changedContainerSymbols.add(`i${sym.name.toLowerCase()}`);
      }
      if (sym.containerName && !isGenericIdentifier(sym.containerName)) {
        changedContainerSymbols.add(sym.containerName.toLowerCase());
        changedContainerSymbols.add(`i${sym.containerName.toLowerCase()}`);
      }
    }
    for (const fPath of input.changedFilePaths) {
      for (const tok of extractDomainFileTokens(fPath)) {
        changedDomainTokens.add(tok);
      }
    }

    const changedSymbols = [...(input.changedSymbolNames ?? [])];

    // If no symbol names were supplied, discover symbols defined in the changed files
    if (changedSymbols.length === 0 && input.changedFilePaths.length > 0) {
      for (const sym of changedFileSymbols) {
        if (!changedSymbols.includes(sym.name)) {
          changedSymbols.push(sym.name);
        }
      }
    }

    // Collect direct importers of changed files for high-precision caller corroboration
    const directImportingFiles = new Set<string>();
    for (const fPath of input.changedFilePaths) {
      const revDeps = await this.knowledge.findReverseDependents(
        input.repositoryId,
        input.commitSha,
        fPath,
        100,
      );
      for (const imp of revDeps.importingFiles) {
        directImportingFiles.add(imp.sourceFilePath);
      }
    }

    const calleesCache = new Map<
      string,
      { imports: IndexedImportRecord[]; references: IndexedReferenceRecord[] }
    >();
    const getCalleesForFile = async (sourceFilePath: string) => {
      let cached = calleesCache.get(sourceFilePath);
      if (!cached) {
        cached = await this.knowledge.findCallees(
          input.repositoryId,
          input.commitSha,
          sourceFilePath,
          100,
        );
        calleesCache.set(sourceFilePath, cached);
      }
      return cached;
    };

    const candidates = new Map<string, CandidateState>();

    const recordCandidate = (
      filePath: string,
      distance: number,
      reason: ImpactReasonType,
      evidence: ImpactEvidence,
    ): void => {
      if (changedFileSet.has(filePath)) {
        return;
      }
      if (!candidates.has(filePath) && candidates.size >= maxImpactedFiles) {
        return;
      }

      const existing = candidates.get(filePath);
      const isTest = isTestFilePath(filePath);
      if (!existing) {
        const reasons = new Set<ImpactReasonType>([reason]);
        if (isTest) {
          reasons.add('affected_test');
        }
        candidates.set(filePath, {
          filePath,
          distance,
          reasons,
          evidence: [evidence],
        });
        return;
      }

      existing.distance = Math.min(existing.distance, distance);
      existing.reasons.add(reason);
      if (isTest) {
        existing.reasons.add('affected_test');
      }
      const alreadyHasEvidence = existing.evidence.some(
        (e) =>
          e.sourceFilePath === evidence.sourceFilePath &&
          e.targetFilePath === evidence.targetFilePath &&
          e.line === evidence.line &&
          e.symbolOrSource === evidence.symbolOrSource,
      );
      if (!alreadyHasEvidence) {
        existing.evidence.push(evidence);
      }
    };

    // 1. Direct symbol callers from Repository Intelligence (filtered against generic name collisions)
    for (const symbolName of changedSymbols) {
      const symMeta = symbolMetaByName.get(symbolName);
      const callers = await this.knowledge.findCallers(
        input.repositoryId,
        input.commitSha,
        symbolName,
        100,
      );
      for (const caller of callers) {
        if (changedFileSet.has(caller.sourceFilePath)) {
          continue;
        }
        const callerCallees = caller.targetFilePath
          ? { imports: [], references: [] }
          : await getCalleesForFile(caller.sourceFilePath);

        if (
          !isCallerLinkedToChangedFiles({
            caller,
            symbolName,
            symbolKind: symMeta?.kind,
            containerName: symMeta?.containerName,
            changedFileSet,
            directImportingFiles,
            changedDomainTokens,
            changedContainerSymbols,
            callerFileImports: callerCallees.imports,
            callerFileReferences: callerCallees.references,
          })
        ) {
          continue;
        }

        recordCandidate(caller.sourceFilePath, 1, 'direct_caller', {
          sourceFilePath: caller.sourceFilePath,
          targetFilePath: caller.targetFilePath ?? symMeta?.filePath ?? input.changedFilePaths[0] ?? '',
          line: caller.line,
          relationship: caller.targetSymbol ? 'semantic_reference' : 'symbol_call',
          symbolOrSource: caller.targetSymbol ?? caller.symbolName,
          explanation: `${caller.sourceFilePath}:${caller.line} calls or references ${caller.targetSymbol ?? symbolName}`,
        });
      }
    }

    // 2. Bounded reverse-dependency BFS for direct and transitive dependents
    const bfsQueue: Array<{ filePath: string; depth: number }> = [
      ...input.changedFilePaths.map((f) => ({ filePath: f, depth: 0 })),
    ];
    for (const [candidatePath, state] of candidates.entries()) {
      if (state.distance === 1) {
        bfsQueue.push({ filePath: candidatePath, depth: 1 });
      }
    }
    const exploredAtDepth = new Map<string, number>();

    while (bfsQueue.length > 0 && candidates.size < maxImpactedFiles) {
      const current = bfsQueue.shift()!;
      if (current.depth >= maxDepth) {
        continue;
      }
      const prevDepth = exploredAtDepth.get(current.filePath);
      if (prevDepth !== undefined && prevDepth <= current.depth) {
        continue;
      }
      exploredAtDepth.set(current.filePath, current.depth);

      const revDeps = await this.knowledge.findReverseDependents(
        input.repositoryId,
        input.commitSha,
        current.filePath,
        100,
      );
      const nextDepth = current.depth + 1;

      for (const imp of revDeps.importingFiles) {
        const reason: ImpactReasonType =
          nextDepth === 1 ? 'direct_dependent' : 'transitive_dependent';
        recordCandidate(imp.sourceFilePath, nextDepth, reason, {
          sourceFilePath: imp.sourceFilePath,
          targetFilePath: current.filePath,
          line: imp.line,
          relationship: 'import',
          symbolOrSource: imp.importSource,
          explanation: `${imp.sourceFilePath}:${imp.line} imports ${current.filePath} (${imp.importSource})`,
        });
        if (nextDepth < maxDepth) {
          bfsQueue.push({ filePath: imp.sourceFilePath, depth: nextDepth });
        }
      }

      for (const ref of revDeps.referencingFiles) {
        const reason: ImpactReasonType =
          nextDepth === 1 ? 'direct_caller' : 'transitive_caller';
        recordCandidate(ref.sourceFilePath, nextDepth, reason, {
          sourceFilePath: ref.sourceFilePath,
          targetFilePath: current.filePath,
          line: ref.line,
          relationship: 'semantic_reference',
          symbolOrSource: ref.targetSymbol ?? ref.symbolName,
          explanation: `${ref.sourceFilePath}:${ref.line} references ${ref.targetSymbol ?? ref.symbolName} in ${current.filePath}`,
        });
        if (nextDepth < maxDepth) {
          bfsQueue.push({ filePath: ref.sourceFilePath, depth: nextDepth });
        }
      }
    }

    // 3. Name-based related test discovery where explicit import edges weren't already recorded
    const allRepoFiles = await this.repoService.listFilesAtRevision(
      input.repositoryId,
      input.commitSha,
    );
    for (const changedPath of input.changedFilePaths) {
      const baseName = path.posix
        .basename(changedPath)
        .replace(/\.[^.]+$/, '')
        .toLowerCase();
      if (!baseName || baseName === 'index') {
        continue;
      }
      for (const repoFile of allRepoFiles) {
        if (
          !changedFileSet.has(repoFile.filePath) &&
          isTestFilePath(repoFile.filePath) &&
          repoFile.filePath.toLowerCase().includes(baseName) &&
          !candidates.has(repoFile.filePath)
        ) {
          recordCandidate(repoFile.filePath, 1, 'affected_test', {
            sourceFilePath: repoFile.filePath,
            targetFilePath: changedPath,
            line: 1,
            relationship: 'test_match',
            symbolOrSource: baseName,
            explanation: `${repoFile.filePath} matches changed file ${changedPath}`,
          });
        }
      }
    }

    // 4. Rank, classify, and explain
    const impactedItems: ImpactedItem[] = Array.from(candidates.values())
      .map((state) => {
        const { impactScore, impactLevel } = scoreImpactCandidate({
          distance: state.distance,
          reasons: state.reasons,
          evidenceCount: state.evidence.length,
        });
        return {
          filePath: state.filePath,
          component: extractComponentName(state.filePath),
          impactScore,
          impactLevel,
          distance: state.distance,
          isTestFile: isTestFilePath(state.filePath),
          reasons: Array.from(state.reasons),
          evidence: state.evidence,
          explanation: buildImpactExplanation(
            state.filePath,
            state.distance,
            state.evidence,
          ),
        };
      })
      .sort((a, b) => {
        if (b.impactScore !== a.impactScore) {
          return b.impactScore - a.impactScore;
        }
        if (a.distance !== b.distance) {
          return a.distance - b.distance;
        }
        return a.filePath.localeCompare(b.filePath);
      });

    const impactedTests = impactedItems.filter((item) => item.isTestFile);
    const affectedComponents = Array.from(
      new Set([
        ...input.changedFilePaths.map((p) => extractComponentName(p)),
        ...impactedItems.map((i) => i.component),
      ]),
    ).sort();

    return {
      ...(prRevisionId ? { prRevisionId } : {}),
      repositoryId: input.repositoryId,
      headCommitSha: input.commitSha,
      maxDepth,
      changedFiles: input.changedFilePaths,
      changedSymbols,
      impactedItems,
      impactedTests,
      affectedComponents,
      summary: {
        changedFilesCount: input.changedFilePaths.length,
        impactedFilesCount: impactedItems.length,
        impactedTestsCount: impactedTests.length,
        affectedComponentsCount: affectedComponents.length,
        highImpactCount: impactedItems.filter((i) => i.impactLevel === 'high')
          .length,
        mediumImpactCount: impactedItems.filter(
          (i) => i.impactLevel === 'medium',
        ).length,
        lowImpactCount: impactedItems.filter((i) => i.impactLevel === 'low')
          .length,
      },
    };
  }
}
