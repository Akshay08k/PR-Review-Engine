import { Injectable } from '@nestjs/common';
import * as path from 'node:path';
import {
  BatchCheckpoint,
  ContextItem,
  RolloverState,
} from './context-engine.types';
import { PrChangedFileRecord } from '../pr-integration/git-provider.types';

export interface FileBatchPlan {
  batchIndex: number;
  files: PrChangedFileRecord[];
  estimatedPatchTokens: number;
}

@Injectable()
export class ContextBatchingService {
  /**
   * Groups changed files into bounded batches, keeping files in the same
   * directory/module together where batch size and token limits permit.
   */
  planBatches(
    changedFiles: PrChangedFileRecord[],
    maxBatchFiles = 20,
    maxBatchTokens = 8000,
  ): FileBatchPlan[] {
    if (changedFiles.length === 0) {
      return [];
    }

    const boundedMaxFiles = Math.max(1, maxBatchFiles);
    const boundedMaxTokens = Math.max(500, maxBatchTokens);

    // Sort by directory then file path so related files sit adjacent for grouping
    const sorted = [...changedFiles].sort((a, b) => {
      const dirA = path.posix.dirname(a.filePath);
      const dirB = path.posix.dirname(b.filePath);
      if (dirA !== dirB) {
        return dirA.localeCompare(dirB);
      }
      return a.filePath.localeCompare(b.filePath);
    });

    const batches: FileBatchPlan[] = [];
    let currentFiles: PrChangedFileRecord[] = [];
    let currentTokens = 0;

    for (const file of sorted) {
      const patchText = file.hunks.map((h) => h.patch).join('\n');
      const fileTokens = Math.max(50, Math.ceil(patchText.length / 4));

      const wouldExceedCount = currentFiles.length >= boundedMaxFiles;
      const wouldExceedTokens =
        currentFiles.length > 0 && currentTokens + fileTokens > boundedMaxTokens;

      if (wouldExceedCount || wouldExceedTokens) {
        batches.push({
          batchIndex: batches.length,
          files: currentFiles,
          estimatedPatchTokens: currentTokens,
        });
        currentFiles = [];
        currentTokens = 0;
      }

      currentFiles.push(file);
      currentTokens += fileTokens;
    }

    if (currentFiles.length > 0) {
      batches.push({
        batchIndex: batches.length,
        files: currentFiles,
        estimatedPatchTokens: currentTokens,
      });
    }

    return batches;
  }

  /**
   * Builds a structured context rollover summary when processed items span multiple
   * batches or approach a single window capacity, retaining references to original evidence.
   */
  buildRolloverState(params: {
    batches: FileBatchPlan[];
    completedCheckpoints: BatchCheckpoint[];
    retainedItems: ContextItem[];
    previousRolloverCount?: number;
  }): RolloverState {
    const completedSet = new Set(
      params.completedCheckpoints.map((c) => c.batchIndex),
    );
    const unresolvedBatchIndices = params.batches
      .map((b) => b.batchIndex)
      .filter((idx) => !completedSet.has(idx));

    const retainedEvidenceIds = params.retainedItems.map((item) => item.id);
    const retainedFileReferences = Array.from(
      new Set(
        params.retainedItems
          .map((item) => item.filePath)
          .filter((p): p is string => Boolean(p)),
      ),
    );

    const summary = [
      `Completed ${params.completedCheckpoints.length}/${params.batches.length} context batches.`,
      `Retained ${retainedEvidenceIds.length} evidence items across ${retainedFileReferences.length} files.`,
      unresolvedBatchIndices.length > 0
        ? `Pending batches: ${unresolvedBatchIndices.join(', ')}.`
        : 'All planned batches processed.',
    ].join(' ');

    return {
      rolloverCount: (params.previousRolloverCount ?? 0) + 1,
      summary,
      retainedEvidenceIds,
      retainedFileReferences,
      unresolvedBatchIndices,
    };
  }
}
