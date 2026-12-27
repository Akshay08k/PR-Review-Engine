import { ContextItem, PreparedContextBundle } from './context-engine.types';

/**
 * Estimates token consumption deterministically (~4 characters per token).
 */
export function estimateTokens(text: string): number {
  if (!text) {
    return 0;
  }
  return Math.max(1, Math.ceil(text.length / 4));
}

/**
 * Deduplicates context items by (sourceType, filePath, startLine, endLine, sourceId),
 * keeping the highest-priority copy when duplicates occur.
 */
export function deduplicateContextItems(items: ContextItem[]): ContextItem[] {
  const byKey = new Map<string, ContextItem>();

  for (const item of items) {
    const key = [
      item.sourceType,
      item.filePath ?? '',
      item.startLine ?? '',
      item.endLine ?? '',
      item.sourceId,
    ].join('|');

    const existing = byKey.get(key);
    if (!existing || item.priorityScore > existing.priorityScore) {
      byKey.set(key, item);
    }
  }

  return Array.from(byKey.values());
}

/**
 * Selects context items sorted by descending priority within the token budget.
 * When multiple batches exist, preserves fair batch representation so earlier batches
 * do not starve later batches' diffs.
 */
export function selectWithinBudget(
  items: ContextItem[],
  tokenBudget: number,
): { selected: ContextItem[]; totalTokens: number; droppedCount: number } {
  const sorted = [...items].sort((a, b) => {
    if (b.priorityScore !== a.priorityScore) {
      return b.priorityScore - a.priorityScore;
    }
    if ((a.batchIndex ?? -1) !== (b.batchIndex ?? -1)) {
      return (a.batchIndex ?? -1) - (b.batchIndex ?? -1);
    }
    return (a.filePath ?? '').localeCompare(b.filePath ?? '');
  });

  const batchIndices = Array.from(
    new Set(
      sorted
        .map((i) => i.batchIndex)
        .filter((idx): idx is number => typeof idx === 'number'),
    ),
  ).sort((a, b) => a - b);

  const selectedIds = new Set<string>();
  const selected: ContextItem[] = [];
  let totalTokens = 0;

  // Phase 1: ensure at least the top diff/changed-file item from every batch is seeded cleanly
  if (batchIndices.length > 1) {
    for (const batchIdx of batchIndices) {
      const batchAnchor = sorted.find(
        (i) => i.batchIndex === batchIdx && i.sourceType === 'pr_diff',
      );
      if (
        batchAnchor &&
        !selectedIds.has(batchAnchor.id) &&
        totalTokens + batchAnchor.estimatedTokens <= tokenBudget
      ) {
        selected.push(batchAnchor);
        selectedIds.add(batchAnchor.id);
        totalTokens += batchAnchor.estimatedTokens;
      }
    }
  }

  let droppedCount = 0;
  for (const item of sorted) {
    if (selectedIds.has(item.id)) {
      continue;
    }
    if (totalTokens + item.estimatedTokens <= tokenBudget) {
      selected.push(item);
      selectedIds.add(item.id);
      totalTokens += item.estimatedTokens;
    } else {
      droppedCount += 1;
    }
  }

  return { selected, totalTokens, droppedCount };
}

export interface BatchContextWindow {
  windowIndex: number;
  batchIndices: number[];
  filePaths: string[];
  items: ContextItem[];
}

/**
 * Partitions prepared context items into sequential batch windows matching
 * ContextBatchingService checkpoints so large multi-batch PRs can perform
 * structured AI rollover across all batches without dropping later files.
 */
export function partitionBundleByBatches(
  bundle: PreparedContextBundle,
  maxWindows = 6,
): BatchContextWindow[] {
  const codeItems = bundle.items.filter(
    (i) => i.sourceType !== 'pr_metadata' && i.sourceType !== 'history',
  );
  if (bundle.checkpoints.length <= 1) {
    return [
      {
        windowIndex: 0,
        batchIndices: [0],
        filePaths: Array.from(
          new Set(
            codeItems.map((i) => i.filePath).filter((p): p is string => Boolean(p)),
          ),
        ),
        items: codeItems,
      },
    ];
  }

  const checkpoints = [...bundle.checkpoints].sort(
    (a, b) => a.batchIndex - b.batchIndex,
  );
  const boundedMaxWindows = Math.max(1, maxWindows);
  const groupSize = Math.max(1, Math.ceil(checkpoints.length / boundedMaxWindows));

  const windows: BatchContextWindow[] = [];
  for (let i = 0; i < checkpoints.length; i += groupSize) {
    const group = checkpoints.slice(i, i + groupSize);
    const batchIndexSet = new Set(group.map((c) => c.batchIndex));
    const itemIdSet = new Set(group.flatMap((c) => c.itemIds));
    const windowFiles = Array.from(new Set(group.flatMap((c) => c.filePaths)));
    const fileSet = new Set(windowFiles);

    const windowItems = codeItems.filter((item) => {
      if (typeof item.batchIndex === 'number') {
        return batchIndexSet.has(item.batchIndex);
      }
      return (
        itemIdSet.has(item.id) ||
        (item.filePath ? fileSet.has(item.filePath) : false)
      );
    });

    if (windowItems.length > 0) {
      windows.push({
        windowIndex: windows.length,
        batchIndices: group.map((c) => c.batchIndex),
        filePaths: windowFiles,
        items: windowItems,
      });
    }
  }

  return windows.length > 0
    ? windows
    : [
        {
          windowIndex: 0,
          batchIndices: [0],
          filePaths: [],
          items: codeItems,
        },
      ];
}
