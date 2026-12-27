import { AiService } from '../src/infrastructure/ai/ai.service';
import { ContextBatchingService } from '../src/modules/context-engine/context-batching.service';
import {
  deduplicateContextItems,
  estimateTokens,
  partitionBundleByBatches,
  selectWithinBudget,
} from '../src/modules/context-engine/context-budget';
import {
  extractContractSignals,
  sliceAroundLines,
  sliceChangedFileContext,
} from '../src/modules/context-engine/context-slicer';
import {
  ContextItem,
  PreparedContextBundle,
} from '../src/modules/context-engine/context-engine.types';
import { ChangeUnderstandingService } from '../src/modules/decision-engine/change-understanding.service';
import { PrChangedFileRecord } from '../src/modules/pr-integration/git-provider.types';

describe('Phase 5 — Context Budget, Batching (400+ files) & Rollover', () => {
  const batching = new ContextBatchingService();

  it('deduplicates and selects highest-priority items within token budget', () => {
    const items: ContextItem[] = [
      {
        id: '1',
        sourceType: 'pr_diff',
        sourceId: 'f1',
        filePath: 'src/a.ts',
        explicitOrInferred: 'explicit',
        retrievalReason: 'diff',
        commitSha: 'abc',
        reliability: 'high',
        priorityScore: 100,
        estimatedTokens: 30,
        content: 'diff content',
      },
      {
        id: '1-dup',
        sourceType: 'pr_diff',
        sourceId: 'f1',
        filePath: 'src/a.ts',
        explicitOrInferred: 'explicit',
        retrievalReason: 'diff',
        commitSha: 'abc',
        reliability: 'high',
        priorityScore: 95,
        estimatedTokens: 30,
        content: 'diff content',
      },
      {
        id: '2',
        sourceType: 'related_test',
        sourceId: 't1',
        filePath: 'test/a.spec.ts',
        explicitOrInferred: 'inferred',
        retrievalReason: 'test',
        commitSha: 'abc',
        reliability: 'medium',
        priorityScore: 80,
        estimatedTokens: 40,
        content: 'test content',
      },
      {
        id: '3',
        sourceType: 'history',
        sourceId: 'h1',
        explicitOrInferred: 'explicit',
        retrievalReason: 'history',
        commitSha: 'abc',
        reliability: 'medium',
        priorityScore: 50,
        estimatedTokens: 50,
        content: 'old history',
      },
    ];

    const deduped = deduplicateContextItems(items);
    expect(deduped).toHaveLength(3);

    const { selected, totalTokens, droppedCount } = selectWithinBudget(
      deduped,
      75,
    );
    expect(selected.map((i) => i.id)).toEqual(['1', '2']);
    expect(totalTokens).toBe(70);
    expect(droppedCount).toBe(1);
    expect(estimateTokens('abcd')).toBe(1);
  });

  it('breaks a 420-file PR into bounded directory-grouped batches and builds rollover state', () => {
    const changedFiles: PrChangedFileRecord[] = Array.from(
      { length: 420 },
      (_, idx) => ({
        id: `cf-${idx}`,
        prRevisionId: 'rev-1',
        filePath: `src/domain-${idx % 10}/file-${idx}.ts`,
        previousPath: null,
        changeType: 'modified',
        additions: 5,
        deletions: 2,
        hunks: [
          {
            oldStart: 1,
            oldLines: 2,
            newStart: 1,
            newLines: 5,
            header: '@@ -1,2 +1,5 @@',
            patch: '+const updated = true;',
          },
        ],
        changedSymbols: [],
      }),
    );

    const batches = batching.planBatches(changedFiles, 25, 8000);
    expect(batches.length).toBeGreaterThanOrEqual(17);
    expect(batches.every((b) => b.files.length <= 25)).toBe(true);
    const totalFilesPlanned = batches.reduce(
      (sum, b) => sum + b.files.length,
      0,
    );
    expect(totalFilesPlanned).toBe(420);

    const rollover = batching.buildRolloverState({
      batches,
      completedCheckpoints: [
        {
          batchIndex: 0,
          filePaths: batches[0].files.map((f) => f.filePath),
          completedAt: new Date().toISOString(),
          itemIds: ['ev-1', 'ev-2'],
          estimatedTokens: 200,
        },
      ],
      retainedItems: [
        {
          id: 'ev-1',
          sourceType: 'pr_diff',
          sourceId: 'cf-0',
          filePath: 'src/domain-0/file-0.ts',
          explicitOrInferred: 'explicit',
          retrievalReason: 'diff',
          commitSha: 'sha1',
          reliability: 'high',
          priorityScore: 100,
          estimatedTokens: 100,
          content: '+const updated = true;',
        },
      ],
    });

    expect(rollover.rolloverCount).toBe(1);
    expect(rollover.retainedEvidenceIds).toEqual(['ev-1']);
    expect(rollover.retainedFileReferences).toEqual([
      'src/domain-0/file-0.ts',
    ]);
    expect(rollover.unresolvedBatchIndices).toHaveLength(batches.length - 1);
  });

  it('extracts hunk-centered line windows, call sites, and cross-layer contract signals', () => {
    const lines = Array.from({ length: 320 }, (_, i) =>
      i === 0
        ? "import { resignationApi } from '../api/resignationApi';"
        : i === 249
          ? '  await resignationApi.withdraw(id);'
          : `const line_${i + 1} = ${i + 1};`,
    );
    const fullText = lines.join('\n');

    const sliced = sliceChangedFileContext({
      fullText,
      hunks: [
        {
          oldStart: 248,
          oldLines: 3,
          newStart: 248,
          newLines: 4,
          header: '@@ -248,3 +248,4 @@',
          patch: '+  await resignationApi.withdraw(id);',
        },
      ],
      changedSymbols: [
        {
          name: 'handleWithdraw',
          kind: 'function',
          startLine: 245,
          endLine: 256,
        },
      ],
    });

    expect(sliced.excerpt).toContain('L1: import { resignationApi }');
    expect(sliced.excerpt).toContain('L250:   await resignationApi.withdraw(id);');

    const callSite = sliceAroundLines({
      fullText,
      focusLines: [250],
      radiusBefore: 2,
      radiusAfter: 2,
    });
    expect(callSite.excerpt).toContain('L250:   await resignationApi.withdraw(id);');

    const signals = extractContractSignals({
      filePath: 'Backend/HRMS/HRMS.Api/Controllers/ResignationsController.cs',
      patchOrContent: '[HttpPatch("{id}/withdraw")]\nawait axiosInstance.get("/resignations/team");',
      changedSymbols: [
        {
          name: 'ResignationDto',
          kind: 'class',
          startLine: 5,
          endLine: 20,
        },
      ],
    });
    expect(signals.routeTerms).toContain('resignations');
    expect(signals.domainTypeTerms).toEqual(
      expect.arrayContaining(['Resignations', 'ResignationDto']),
    );
  });

  it('partitions multi-batch bundles and consumes rollover across ChangeUnderstanding passes', async () => {
    const bundle: PreparedContextBundle = {
      sessionId: 'sess-mb',
      prRevisionId: 'rev-mb',
      repositoryId: 'repo-mb',
      headCommitSha: 'deadbeef',
      contextQuality: 'limited',
      limitations: [],
      items: [
        {
          id: 'diff-0',
          sourceType: 'pr_diff',
          sourceId: 'cf-0',
          filePath: 'src/a.ts',
          batchIndex: 0,
          explicitOrInferred: 'explicit',
          retrievalReason: 'diff',
          commitSha: 'deadbeef',
          reliability: 'high',
          priorityScore: 100,
          estimatedTokens: 30,
          content: '+export const a = 1;',
        },
        {
          id: 'diff-1',
          sourceType: 'pr_diff',
          sourceId: 'cf-1',
          filePath: 'src/b.ts',
          batchIndex: 1,
          explicitOrInferred: 'explicit',
          retrievalReason: 'diff',
          commitSha: 'deadbeef',
          reliability: 'high',
          priorityScore: 100,
          estimatedTokens: 30,
          content: '+export const b = 2;',
        },
      ],
      checkpoints: [
        {
          batchIndex: 0,
          filePaths: ['src/a.ts'],
          completedAt: '2026-12-27T00:00:00Z',
          itemIds: ['diff-0'],
          estimatedTokens: 30,
        },
        {
          batchIndex: 1,
          filePaths: ['src/b.ts'],
          completedAt: '2026-12-27T00:00:00Z',
          itemIds: ['diff-1'],
          estimatedTokens: 30,
        },
      ],
      rollover: {
        rolloverCount: 1,
        summary: 'Completed 2/2 context batches.',
        retainedEvidenceIds: ['diff-0', 'diff-1'],
        retainedFileReferences: ['src/a.ts', 'src/b.ts'],
        unresolvedBatchIndices: [],
      },
      stats: {
        totalTokens: 60,
        tokenBudget: 24000,
        droppedItemsCount: 0,
        batchCount: 2,
        cacheHits: 0,
        cacheMisses: 2,
      },
    };

    const windows = partitionBundleByBatches(bundle, 6);
    expect(windows).toHaveLength(2);
    expect(windows[0].items.map((i) => i.filePath)).toEqual(['src/a.ts']);
    expect(windows[1].items.map((i) => i.filePath)).toEqual(['src/b.ts']);

    const mockAi = {
      isAvailable: () => true,
      reasonStructured: jest
        .fn()
        .mockResolvedValueOnce({
          provider: 'openai_compatible',
          model: 'test-model',
          data: {
            technicalSummary: 'Added constant a in batch 0.',
            inferredIntent: 'Add exports across modules.',
            intentAlignment: 'aligned',
            intentAlignmentRationale: 'Matches.',
            modifiedContracts: [
              {
                area: 'api',
                name: 'ModuleA',
                changeSummary: 'Export a',
                filePaths: ['src/a.ts'],
              },
            ],
            importantChanges: [],
            riskHypotheses: ['Risk from batch 0'],
            knowledgeGaps: [],
          },
        })
        .mockResolvedValueOnce({
          provider: 'openai_compatible',
          model: 'test-model',
          data: {
            technicalSummary: 'Added constant b in batch 1.',
            inferredIntent: 'Add exports across modules.',
            intentAlignment: 'aligned',
            intentAlignmentRationale: 'Matches both batches.',
            modifiedContracts: [
              {
                area: 'api',
                name: 'ModuleB',
                changeSummary: 'Export b',
                filePaths: ['src/b.ts'],
              },
            ],
            importantChanges: [],
            riskHypotheses: ['Risk from batch 1'],
            knowledgeGaps: [],
          },
        }),
    } as unknown as AiService;

    const cu = new ChangeUnderstandingService(mockAi);
    const res = await cu.analyze(bundle);
    expect(mockAi.reasonStructured).toHaveBeenCalledTimes(2);
    expect(res.understanding?.modifiedContracts).toHaveLength(2);
    expect(res.understanding?.riskHypotheses).toEqual([
      'Risk from batch 0',
      'Risk from batch 1',
    ]);
  });
});
