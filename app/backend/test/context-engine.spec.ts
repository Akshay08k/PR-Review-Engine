import { ContextBatchingService } from '../src/modules/context-engine/context-batching.service';
import {
  deduplicateContextItems,
  estimateTokens,
  selectWithinBudget,
} from '../src/modules/context-engine/context-budget';
import { ContextItem } from '../src/modules/context-engine/context-engine.types';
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
});
