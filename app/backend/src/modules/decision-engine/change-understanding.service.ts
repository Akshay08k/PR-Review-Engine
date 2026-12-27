import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AiService } from '../../infrastructure/ai/ai.service';
import { AppError } from '../../infrastructure/errors/app.error';
import {
  BatchContextWindow,
  partitionBundleByBatches,
} from '../context-engine/context-budget';
import { PreparedContextBundle } from '../context-engine/context-engine.types';
import { ImpactAnalysisReport } from '../impact-analysis/impact-analysis.types';
import {
  AiChangeUnderstanding,
  DecisionPartialFailure,
} from './decision-engine.types';

const aiChangeUnderstandingSchema = z.object({
  technicalSummary: z.string().min(1),
  inferredIntent: z.string().min(1),
  intentAlignment: z.enum([
    'aligned',
    'partially_aligned',
    'unclear',
    'diverges',
  ]),
  intentAlignmentRationale: z.string().min(1),
  modifiedContracts: z
    .array(
      z.object({
        area: z.string().min(1),
        name: z.string().min(1),
        changeSummary: z.string().min(1),
        filePaths: z.array(z.string().min(1)).default([]),
      }),
    )
    .default([]),
  importantChanges: z
    .array(
      z.object({
        title: z.string().min(1),
        filePath: z.string().min(1),
        summary: z.string().min(1),
      }),
    )
    .default([]),
  riskHypotheses: z.array(z.string().min(1)).default([]),
  knowledgeGaps: z.array(z.string().min(1)).default([]),
});

export interface ChangeUnderstandingResult {
  understanding?: AiChangeUnderstanding;
  aiUsed: boolean;
  partialFailure?: DecisionPartialFailure;
  limitation?: string;
}

@Injectable()
export class ChangeUnderstandingService {
  constructor(private readonly ai: AiService) {}

  /**
   * Synthesizes structured technical understanding, inferred developer intent,
   * modified contracts, risk hypotheses, and knowledge gaps from the PR diff
   * and retrieved context independently of sparse PR descriptions.
   */
  async analyze(
    bundle: PreparedContextBundle,
    impactReport?: ImpactAnalysisReport,
  ): Promise<ChangeUnderstandingResult> {
    if (!this.ai.isAvailable()) {
      return { aiUsed: false };
    }

    const knownFiles = new Set<string>([
      ...bundle.items
        .map((i) => i.filePath)
        .filter((p): p is string => Boolean(p)),
      ...(impactReport?.changedFiles ?? []),
      ...(bundle.rollover?.retainedFileReferences ?? []),
    ]);

    const windows = partitionBundleByBatches(bundle, 6);
    let accumulated: AiChangeUnderstanding | undefined;

    try {
      for (const window of windows) {
        const userPrompt = this.buildPrompt(
          bundle,
          window,
          windows.length,
          accumulated,
          impactReport,
        );

        const response = await this.ai.reasonStructured(
          {
            systemPrompt: [
              'You are a senior software engineer analyzing a Pull Request to build technical change understanding before defect review.',
              'Analyze the actual Git diffs and surrounding context rather than trusting or repeating the PR title.',
              'Return strict JSON matching: { "technicalSummary": string, "inferredIntent": string, "intentAlignment": "aligned"|"partially_aligned"|"unclear"|"diverges", "intentAlignmentRationale": string, "modifiedContracts": [{ "area": string, "name": string, "changeSummary": string, "filePaths": string[] }], "importantChanges": [{ "title": string, "filePath": string, "summary": string }], "riskHypotheses": string[], "knowledgeGaps": string[] }.',
              'Only cite filePaths present in the supplied context. Note contract/auth/DTO/query shifts explicitly and list concrete riskHypotheses to investigate. Do not fabricate build/test results.',
            ].join(' '),
            userPrompt,
            maxTokens: 1600,
            temperature: 0.1,
            responseFormat: 'json_object',
          },
          aiChangeUnderstandingSchema,
        );

        if (!response) {
          if (accumulated) {
            return { understanding: accumulated, aiUsed: true };
          }
          return {
            aiUsed: false,
            partialFailure: {
              stage: 'ai_reasoning',
              code: 'AI_INVALID_CHANGE_UNDERSTANDING',
              message:
                'AI provider returned unparseable or schema-invalid output for Change Understanding.',
              occurredAt: new Date().toISOString(),
            },
            limitation:
              'AI Change Understanding returned invalid output and was omitted; metadata summary preserved.',
          };
        }

        const data = response.data;
        const current: AiChangeUnderstanding = {
          source: 'ai',
          technicalSummary: data.technicalSummary,
          inferredIntent: data.inferredIntent,
          intentAlignment: data.intentAlignment,
          intentAlignmentRationale: data.intentAlignmentRationale,
          modifiedContracts: (data.modifiedContracts ?? []).map((contract) => ({
            ...contract,
            filePaths: (contract.filePaths ?? []).filter((p) =>
              knownFiles.has(p),
            ),
          })),
          importantChanges: (data.importantChanges ?? []).filter((change) =>
            knownFiles.has(change.filePath),
          ),
          riskHypotheses: data.riskHypotheses ?? [],
          knowledgeGaps: data.knowledgeGaps ?? [],
        };

        accumulated = accumulated
          ? this.mergeUnderstandings(accumulated, current)
          : current;
      }

      return accumulated
        ? { understanding: accumulated, aiUsed: true }
        : { aiUsed: false };
    } catch (err) {
      if (accumulated) {
        return {
          understanding: accumulated,
          aiUsed: true,
          limitation:
            'Partial multi-batch AI Change Understanding completed before subsequent batch failure.',
        };
      }
      const code =
        err instanceof AppError
          ? err.code
          : err instanceof Error && err.name === 'TimeoutError'
            ? 'AI_PROVIDER_TIMEOUT'
            : 'AI_CHANGE_UNDERSTANDING_ERROR';
      const message =
        err instanceof Error
          ? err.message
          : 'AI Change Understanding failed unexpectedly';

      return {
        aiUsed: false,
        partialFailure: {
          stage: 'ai_reasoning',
          code,
          message,
          occurredAt: new Date().toISOString(),
        },
        limitation:
          'AI Change Understanding failed and was omitted; deterministic metadata summary preserved.',
      };
    }
  }

  private mergeUnderstandings(
    prev: AiChangeUnderstanding,
    next: AiChangeUnderstanding,
  ): AiChangeUnderstanding {
    const contractMap = new Map(
      prev.modifiedContracts.map((c) => [`${c.area}|${c.name}`, c]),
    );
    for (const c of next.modifiedContracts) {
      const key = `${c.area}|${c.name}`;
      if (!contractMap.has(key)) {
        contractMap.set(key, c);
      }
    }

    const changeMap = new Map(
      prev.importantChanges.map((c) => [`${c.filePath}|${c.title}`, c]),
    );
    for (const c of next.importantChanges) {
      const key = `${c.filePath}|${c.title}`;
      if (!changeMap.has(key)) {
        changeMap.set(key, c);
      }
    }

    return {
      source: 'ai',
      technicalSummary: next.technicalSummary.includes(prev.technicalSummary)
        ? next.technicalSummary
        : `${prev.technicalSummary}\n\n${next.technicalSummary}`,
      inferredIntent: next.inferredIntent || prev.inferredIntent,
      intentAlignment: next.intentAlignment,
      intentAlignmentRationale: next.intentAlignmentRationale,
      modifiedContracts: Array.from(contractMap.values()),
      importantChanges: Array.from(changeMap.values()),
      riskHypotheses: Array.from(
        new Set([...prev.riskHypotheses, ...next.riskHypotheses]),
      ),
      knowledgeGaps: Array.from(
        new Set([...prev.knowledgeGaps, ...next.knowledgeGaps]),
      ),
    };
  }

  private buildPrompt(
    bundle: PreparedContextBundle,
    window: BatchContextWindow,
    totalWindows: number,
    prior?: AiChangeUnderstanding,
    impactReport?: ImpactAnalysisReport,
  ): string {
    const sections: string[] = [];

    const prMeta = bundle.items.find((i) => i.sourceType === 'pr_metadata');
    if (prMeta) {
      sections.push(`PR Metadata:\n${prMeta.content}`);
    }

    if (totalWindows > 1) {
      sections.push(
        `Multi-Batch Rollover Window ${window.windowIndex + 1}/${totalWindows} (batches ${window.batchIndices.join(', ')}; ${bundle.rollover?.summary ?? ''})`,
      );
    }

    if (prior) {
      sections.push(
        [
          'Prior Rollover Understanding (carry forward and integrate with this batch):',
          `Technical Summary so far: ${prior.technicalSummary.slice(0, 1200)}`,
          `Known Contracts: ${prior.modifiedContracts.map((c) => `${c.area}:${c.name}`).join(', ') || 'none'}`,
          `Prior Risk Hypotheses: ${prior.riskHypotheses.slice(0, 5).join('; ') || 'none'}`,
        ].join('\n'),
      );
    }

    if (impactReport) {
      sections.push(
        [
          'Impact Overview:',
          `- Affected components: ${impactReport.affectedComponents.join(', ') || 'none'}`,
          `- Changed symbols: ${impactReport.changedSymbols.slice(0, 30).join(', ') || 'none'}`,
          `- Impacted files count: ${impactReport.summary.impactedFilesCount}, impacted tests count: ${impactReport.summary.impactedTestsCount}`,
        ].join('\n'),
      );
    }

    const diffItems = window.items.filter((i) => i.sourceType === 'pr_diff');
    const surroundingItems = window.items.filter(
      (i) => i.sourceType !== 'pr_diff' && i.sourceType !== 'pr_metadata',
    );

    let budgetChars = 20000;
    const diffBlocks: string[] = [];
    for (const item of diffItems) {
      if (budgetChars <= 0) break;
      const chunk = `[diff] ${item.filePath ?? item.sourceId}\n${item.content.slice(0, Math.min(3000, budgetChars))}`;
      diffBlocks.push(chunk);
      budgetChars -= chunk.length;
    }
    if (diffBlocks.length > 0) {
      sections.push(`Diff Hunks:\n${diffBlocks.join('\n---\n')}`);
    }

    const contextBlocks: string[] = [];
    let surroundingBudget = 12000;
    for (const item of surroundingItems.slice(0, 16)) {
      if (surroundingBudget <= 0) break;
      const chunk = `[${item.sourceType}] ${item.filePath ?? item.sourceId} (${item.retrievalReason})\n${item.content.slice(0, Math.min(1800, surroundingBudget))}`;
      contextBlocks.push(chunk);
      surroundingBudget -= chunk.length;
    }
    if (contextBlocks.length > 0) {
      sections.push(`Supporting Context:\n${contextBlocks.join('\n---\n')}`);
    }

    return sections.join('\n\n');
  }
}
