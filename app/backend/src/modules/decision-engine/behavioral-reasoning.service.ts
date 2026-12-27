import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AiService } from '../../infrastructure/ai/ai.service';
import { AppError } from '../../infrastructure/errors/app.error';
import { redactSecrets } from '../../infrastructure/security/secret-redactor';
import {
  BatchContextWindow,
  partitionBundleByBatches,
} from '../context-engine/context-budget';
import { PreparedContextBundle } from '../context-engine/context-engine.types';
import { ImpactAnalysisReport } from '../impact-analysis/impact-analysis.types';
import {
  AiChangeUnderstanding,
  DecisionPartialFailure,
  ReasoningFocusArea,
  ReviewFinding,
} from './decision-engine.types';

const aiBehavioralFindingsSchema = z.object({
  findings: z
    .array(
      z.object({
        focusArea: z
          .enum([
            'logic_edge_cases',
            'security_authorization',
            'data_integrity',
            'caller_contract_compatibility',
            'test_confidence',
          ])
          .optional(),
        dimension: z.enum([
          'technical_correctness',
          'logic_behavior',
          'code_quality',
          'test_confidence',
          'business_compliance',
          'change_risk',
        ]),
        severity: z.enum(['critical', 'high', 'medium', 'low', 'info']),
        confidence: z.enum(['high', 'medium', 'low']),
        title: z.string().min(1),
        description: z.string().min(1),
        whyItMatters: z.string().min(1),
        suggestedFix: z
          .string()
          .nullable()
          .optional()
          .transform((v) => v?.trim() || undefined),
        verificationQuestion: z
          .string()
          .nullable()
          .optional()
          .transform((v) => v?.trim() || undefined),
        filePath: z.string().min(1),
        startLine: z.number().int().positive().nullable().optional(),
        snippet: z
          .string()
          .nullable()
          .optional()
          .transform((v) => v?.trim() || undefined),
        symbolName: z
          .string()
          .nullable()
          .optional()
          .transform((v) => v?.trim() || undefined),
        explanation: z.string().min(1),
      }),
    )
    .default([]),
});

export interface BehavioralReasoningResult {
  aiFindings: ReviewFinding[];
  aiUsed: boolean;
  aiFailures: DecisionPartialFailure[];
  aiLimitations: string[];
}

@Injectable()
export class BehavioralReasoningService {
  constructor(private readonly ai: AiService) {}

  /**
   * Executes hypothesis-driven multi-focus AI behavioral reasoning across:
   *  1) Implementation logic, edge cases, security/authorization, and data integrity
   *  2) Caller/contract compatibility, impact regressions, and missing test scenarios
   * Consumes PreparedContextBundle (via batch rollover windows), AiChangeUnderstanding,
   * ImpactAnalysisReport, and repository FeedbackLearning conventions.
   */
  async analyze(params: {
    bundle: PreparedContextBundle;
    understanding?: AiChangeUnderstanding;
    impactReport?: ImpactAnalysisReport;
    feedbackNotes?: string[];
  }): Promise<BehavioralReasoningResult> {
    if (!this.ai.isAvailable()) {
      return {
        aiFindings: [],
        aiUsed: false,
        aiFailures: [],
        aiLimitations: [],
      };
    }

    const { bundle, understanding, impactReport, feedbackNotes = [] } = params;
    const knownFiles = new Set<string>([
      ...bundle.items
        .map((i) => i.filePath)
        .filter((p): p is string => Boolean(p)),
      ...(impactReport?.changedFiles ?? []),
      ...(impactReport?.impactedItems.map((i) => i.filePath) ?? []),
      ...(bundle.rollover?.retainedFileReferences ?? []),
    ]);

    const windows = partitionBundleByBatches(bundle, 6);
    const collectedFindings: ReviewFinding[] = [];
    const aiFailures: DecisionPartialFailure[] = [];
    const aiLimitations: string[] = [];
    let anySucceeded = false;

    for (const window of windows) {
      // Focus Pass A: Implementation correctness, authorization/security, edge cases & data integrity
      const implRes = await this.runFocusedPass({
        passName: 'impl_security_data',
        defaultFocus: 'logic_edge_cases',
        bundle,
        window,
        totalWindows: windows.length,
        knownFiles,
        understanding,
        impactReport,
        feedbackNotes,
        systemPrompt: [
          'You are a principal software reviewer performing deep behavioral, security, and data-integrity analysis on PR diffs and changed symbols.',
          'Specifically investigate: (1) authorization/role attributes and permission expansions (including exact role string casing), (2) data-access/ORM queries (eager loading, tracking, ordering + FirstOrDefault selecting newest/multiple rows, unbounded lists), (3) null-handling, error paths, and edge cases.',
          'Provide concrete suggestedFix instructions and a verificationQuestion whenever runtime config, auth claims, or external specs create uncertainty.',
          'Return strict JSON: { "findings": [{ "focusArea": "logic_edge_cases"|"security_authorization"|"data_integrity", "dimension": "technical_correctness"|"logic_behavior"|"code_quality"|"test_confidence"|"business_compliance"|"change_risk", "severity": "critical"|"high"|"medium"|"low"|"info", "confidence": "high"|"medium"|"low", "title": string, "description": string, "whyItMatters": string, "suggestedFix": string, "verificationQuestion": string, "filePath": string, "startLine": number, "snippet": string (exact verbatim line or expression from filePath), "symbolName": string (exact method/class/function identifier if applicable), "explanation": string }] }.',
          'Only use severity "critical" with confidence "high" for indisputable, directly observable security vulnerabilities, auth bypasses, data-loss bugs, or crashing errors with exact verbatim snippet.',
          'Only cite filePaths present in the supplied context. Distinguish potential concerns when external state is unknown; do not fabricate build/test results.',
        ].join(' '),
        includeKinds: ['pr_diff', 'changed_file', 'callee'],
      });

      if (implRes.succeeded) {
        anySucceeded = true;
        collectedFindings.push(...implRes.findings);
      } else if (implRes.failure) {
        aiFailures.push(implRes.failure);
        if (implRes.limitation) {
          aiLimitations.push(implRes.limitation);
        }
        // Abort subsequent calls on transport/rate-limit failure to preserve latency & free quota
        if (this.isAbortableErrorCode(implRes.failure.code)) {
          break;
        }
      }

      // Focus Pass B: Caller/contract compatibility, impact regressions, and concrete test gaps
      const hasImpactOrCallers =
        (impactReport?.impactedItems.length ?? 0) > 0 ||
        window.items.some(
          (i) =>
            i.sourceType === 'caller' ||
            i.sourceType === 'contract' ||
            i.sourceType === 'related_test',
        );

      if (hasImpactOrCallers) {
        const compatRes = await this.runFocusedPass({
          passName: 'caller_contract_tests',
          defaultFocus: 'caller_contract_compatibility',
          bundle,
          window,
          totalWindows: windows.length,
          knownFiles,
          understanding,
          impactReport,
          feedbackNotes,
          systemPrompt: [
            'You are a principal integration & reliability reviewer evaluating cross-file caller compatibility, DTO/API contract alignment, behavioral regression risk across impacted dependents, and missing test coverage.',
            'Investigate how modified endpoints, DTOs, mappers, or shared UI components affect callers, contracts, and impacted files, and name concrete test scenarios missing for changed runtime branches.',
            'Provide concrete suggestedFix recommendations and a verificationQuestion where consumer assumptions cannot be verified from source alone.',
            'Return strict JSON: { "findings": [{ "focusArea": "caller_contract_compatibility"|"test_confidence"|"logic_edge_cases", "dimension": "change_risk"|"test_confidence"|"technical_correctness"|"logic_behavior"|"code_quality", "severity": "critical"|"high"|"medium"|"low"|"info", "confidence": "high"|"medium"|"low", "title": string, "description": string, "whyItMatters": string, "suggestedFix": string, "verificationQuestion": string, "filePath": string, "startLine": number, "snippet": string (exact verbatim code from filePath), "symbolName": string, "explanation": string }] }.',
            'Only cite filePaths present in the supplied context or impact report. Do not invent build/test results.',
          ].join(' '),
          includeKinds: [
            'pr_diff',
            'contract',
            'caller',
            'related_test',
            'changed_file',
          ],
        });

        if (compatRes.succeeded) {
          anySucceeded = true;
          collectedFindings.push(...compatRes.findings);
        } else if (compatRes.failure) {
          aiFailures.push(compatRes.failure);
          if (compatRes.limitation) {
            aiLimitations.push(compatRes.limitation);
          }
          if (this.isAbortableErrorCode(compatRes.failure.code)) {
            break;
          }
        }
      }
    }

    return {
      aiFindings: collectedFindings,
      aiUsed: anySucceeded,
      aiFailures,
      aiLimitations: Array.from(new Set(aiLimitations)),
    };
  }

  private async runFocusedPass(params: {
    passName: string;
    defaultFocus: ReasoningFocusArea;
    bundle: PreparedContextBundle;
    window: BatchContextWindow;
    totalWindows: number;
    knownFiles: Set<string>;
    understanding?: AiChangeUnderstanding;
    impactReport?: ImpactAnalysisReport;
    feedbackNotes: string[];
    systemPrompt: string;
    includeKinds: string[];
  }): Promise<{
    succeeded: boolean;
    findings: ReviewFinding[];
    failure?: DecisionPartialFailure;
    limitation?: string;
  }> {
    const userPrompt = this.buildPassPrompt(params);

    try {
      const result = await this.ai.reasonStructured(
        {
          systemPrompt: params.systemPrompt,
          userPrompt,
          maxTokens: 1800,
          temperature: 0.1,
          responseFormat: 'json_object',
        },
        aiBehavioralFindingsSchema,
      );

      if (!result) {
        return {
          succeeded: false,
          findings: [],
          failure: {
            stage: 'ai_reasoning',
            code: 'AI_INVALID_RESPONSE',
            message: `AI provider returned invalid schema output during ${params.passName} pass.`,
            occurredAt: new Date().toISOString(),
          },
          limitation:
            'One AI behavioral reasoning pass returned an invalid response; remaining verified checks and findings are preserved.',
        };
      }

      const findings: ReviewFinding[] = (result.data.findings ?? [])
        .filter((f) => params.knownFiles.has(f.filePath))
        .map((f, idx) => {
          const redactedSnippet = f.snippet
            ? redactSecrets(f.snippet).redactedText.slice(0, 320)
            : undefined;
          return {
            id: `ai:${params.bundle.headCommitSha}:${params.passName}:w${params.window.windowIndex}:${idx}:${f.filePath}`,
            dimension: f.dimension,
            classification: 'potential_concern',
            severity: f.severity,
            confidence: f.confidence,
            focusArea: f.focusArea ?? params.defaultFocus,
            title: f.title,
            description: f.description,
            whyItMatters: f.whyItMatters,
            ...(f.suggestedFix ? { suggestedFix: f.suggestedFix } : {}),
            ...(f.verificationQuestion
              ? { verificationQuestion: f.verificationQuestion }
              : {}),
            evidence: [
              {
                sourceType: `ai_${params.passName}`,
                filePath: f.filePath,
                startLine: f.startLine ?? undefined,
                ...(redactedSnippet ? { snippet: redactedSnippet } : {}),
                ...(f.symbolName ? { symbolName: f.symbolName } : {}),
                explanation: f.explanation,
              },
            ],
            origin: 'ai_reasoned',
          };
        });

      return { succeeded: true, findings };
    } catch (err) {
      const code =
        err instanceof AppError
          ? err.code
          : err instanceof Error && err.name === 'TimeoutError'
            ? 'AI_PROVIDER_TIMEOUT'
            : 'AI_REASONING_ERROR';
      const message =
        err instanceof Error
          ? err.message
          : 'AI behavioral reasoning failed unexpectedly';
      return {
        succeeded: false,
        findings: [],
        failure: {
          stage: 'ai_reasoning',
          code,
          message,
          occurredAt: new Date().toISOString(),
        },
        limitation:
          'AI behavioral reasoning failed during evaluation; deterministic checks and any completed passes remain preserved.',
      };
    }
  }

  private buildPassPrompt(params: {
    passName: string;
    bundle: PreparedContextBundle;
    window: BatchContextWindow;
    totalWindows: number;
    understanding?: AiChangeUnderstanding;
    impactReport?: ImpactAnalysisReport;
    feedbackNotes: string[];
    includeKinds: string[];
  }): string {
    const sections: string[] = [];

    sections.push(
      `Context Quality: ${params.bundle.contextQuality}\nLimitations: ${params.bundle.limitations.join('; ') || 'none'}`,
    );

    if (params.totalWindows > 1) {
      sections.push(
        `Multi-Batch Rollover Window ${params.window.windowIndex + 1}/${params.totalWindows} (batches ${params.window.batchIndices.join(', ')})`,
      );
    }

    if (params.understanding) {
      sections.push(
        [
          'Change Understanding Context:',
          `- Technical Summary: ${params.understanding.technicalSummary}`,
          `- Modified Contracts: ${params.understanding.modifiedContracts.map((c) => `${c.area}:${c.name} -> ${c.changeSummary}`).join('; ') || 'none'}`,
          `- Risk Hypotheses to Investigate: ${params.understanding.riskHypotheses.join(' | ') || 'none'}`,
          `- Known Gaps: ${params.understanding.knowledgeGaps.join(' | ') || 'none'}`,
        ].join('\n'),
      );
    }

    if (params.impactReport && params.passName === 'caller_contract_tests') {
      const topImpacted = params.impactReport.impactedItems
        .slice(0, 12)
        .map(
          (i) =>
            `- [${i.impactLevel} ${i.impactScore}] ${i.filePath} (depth ${i.distance}): ${i.explanation}`,
        )
        .join('\n');
      sections.push(
        [
          'Impact Analysis Candidates:',
          `Affected components: ${params.impactReport.affectedComponents.join(', ') || 'none'}`,
          `Impacted tests: ${params.impactReport.impactedTests.map((t) => t.filePath).join(', ') || 'none'}`,
          topImpacted || 'None identified.',
        ].join('\n'),
      );
    }

    if (params.feedbackNotes.length > 0) {
      sections.push(
        `Repository Reviewer Feedback Precedent:\n${params.feedbackNotes.join('\n')}`,
      );
    }

    const kindOrder = new Map(params.includeKinds.map((k, idx) => [k, idx]));
    const prioritizedItems = params.window.items
      .filter((i) => kindOrder.has(i.sourceType))
      .sort((a, b) => {
        const ka = kindOrder.get(a.sourceType) ?? 99;
        const kb = kindOrder.get(b.sourceType) ?? 99;
        if (ka !== kb) return ka - kb;
        return b.priorityScore - a.priorityScore;
      });

    let charBudget = 24000;
    const itemBlocks: string[] = [];
    for (const item of prioritizedItems.slice(0, 24)) {
      if (charBudget <= 0) break;
      const slice = item.content.slice(0, Math.min(2800, charBudget));
      const lineInfo =
        item.startLine && item.endLine
          ? ` L${item.startLine}-L${item.endLine}`
          : '';
      const block = `[${item.sourceType}] ${item.filePath ?? item.sourceId}${lineInfo} (${item.retrievalReason})\n${slice}`;
      itemBlocks.push(block);
      charBudget -= block.length;
    }

    sections.push(`Source Context Items:\n${itemBlocks.join('\n---\n')}`);
    return sections.join('\n\n');
  }

  private isAbortableErrorCode(code: string): boolean {
    return (
      code === 'AI_RATE_LIMITED' ||
      code === 'AI_PROVIDER_TIMEOUT' ||
      code === 'AI_PROVIDER_ERROR'
    );
  }
}
