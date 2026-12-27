import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AiService } from '../../infrastructure/ai/ai.service';
import { AppError } from '../../infrastructure/errors/app.error';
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
    ]);

    const userPrompt = this.buildPrompt(bundle, impactReport);

    try {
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
      const understanding: AiChangeUnderstanding = {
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

      return { understanding, aiUsed: true };
    } catch (err) {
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

  private buildPrompt(
    bundle: PreparedContextBundle,
    impactReport?: ImpactAnalysisReport,
  ): string {
    const sections: string[] = [];

    const prMeta = bundle.items.find((i) => i.sourceType === 'pr_metadata');
    if (prMeta) {
      sections.push(`PR Metadata:\n${prMeta.content}`);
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

    const diffItems = bundle.items.filter((i) => i.sourceType === 'pr_diff');
    const surroundingItems = bundle.items.filter(
      (i) => i.sourceType !== 'pr_diff' && i.sourceType !== 'pr_metadata',
    );

    let budgetChars = 18000;
    const diffBlocks: string[] = [];
    for (const item of diffItems) {
      if (budgetChars <= 0) break;
      const chunk = `[diff] ${item.filePath ?? item.sourceId}\n${item.content.slice(0, Math.min(2500, budgetChars))}`;
      diffBlocks.push(chunk);
      budgetChars -= chunk.length;
    }
    if (diffBlocks.length > 0) {
      sections.push(`Diff Hunks:\n${diffBlocks.join('\n---\n')}`);
    }

    const contextBlocks: string[] = [];
    let surroundingBudget = 8000;
    for (const item of surroundingItems.slice(0, 12)) {
      if (surroundingBudget <= 0) break;
      const chunk = `[${item.sourceType}] ${item.filePath ?? item.sourceId} (${item.retrievalReason})\n${item.content.slice(0, Math.min(1000, surroundingBudget))}`;
      contextBlocks.push(chunk);
      surroundingBudget -= chunk.length;
    }
    if (contextBlocks.length > 0) {
      sections.push(`Supporting Context:\n${contextBlocks.join('\n---\n')}`);
    }

    return sections.join('\n\n');
  }
}
