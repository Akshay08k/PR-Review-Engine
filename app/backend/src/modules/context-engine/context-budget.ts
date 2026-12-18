import { ContextItem } from './context-engine.types';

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
 */
export function selectWithinBudget(
  items: ContextItem[],
  tokenBudget: number,
): { selected: ContextItem[]; totalTokens: number; droppedCount: number } {
  const sorted = [...items].sort((a, b) => {
    if (b.priorityScore !== a.priorityScore) {
      return b.priorityScore - a.priorityScore;
    }
    return (a.filePath ?? '').localeCompare(b.filePath ?? '');
  });

  const selected: ContextItem[] = [];
  let totalTokens = 0;
  let droppedCount = 0;

  for (const item of sorted) {
    if (totalTokens + item.estimatedTokens <= tokenBudget) {
      selected.push(item);
      totalTokens += item.estimatedTokens;
    } else {
      droppedCount += 1;
    }
  }

  return { selected, totalTokens, droppedCount };
}
