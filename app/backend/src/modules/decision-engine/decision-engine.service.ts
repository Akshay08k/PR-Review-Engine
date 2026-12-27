import { Injectable, Optional } from '@nestjs/common';
import { z } from 'zod';
import { AiService } from '../../infrastructure/ai/ai.service';
import { AppError } from '../../infrastructure/errors/app.error';
import { partitionBundleByBatches } from '../context-engine/context-budget';
import { ContextEngineService } from '../context-engine/context-engine.service';
import { PreparedContextBundle } from '../context-engine/context-engine.types';
import {
  extractRuleKey,
  FeedbackLearningService,
} from '../feedback-learning/feedback-learning.service';
import { CalibrationRuleRecord } from '../feedback-learning/feedback-learning.types';
import { ImpactAnalysisService } from '../impact-analysis/impact-analysis.service';
import { ChangeUnderstandingService } from './change-understanding.service';
import {
  AiChangeUnderstanding,
  ChangeSummary,
  DecisionEvaluationInput,
  DecisionPartialFailure,
  DeterministicCheckInput,
  EvaluationCoverage,
  PrDecisionReport,
  ReviewFinding,
  ScoringConfig,
} from './decision-engine.types';
import { runDeterministicEvaluation } from './deterministic-evaluator';
import { scoreDecisionEvaluation } from './scoring-model';

const aiFindingsResponseSchema = z.object({
  findings: z
    .array(
      z.object({
        dimension: z.enum([
          'technical_correctness',
          'logic_behavior',
          'code_quality',
          'test_confidence',
          'business_compliance',
          'change_risk',
        ]),
        severity: z.enum(['high', 'medium', 'low', 'info']),
        confidence: z.enum(['high', 'medium', 'low']),
        title: z.string().min(1),
        description: z.string().min(1),
        whyItMatters: z.string().min(1),
        filePath: z.string().min(1),
        startLine: z.number().int().positive().nullable().optional(),
        explanation: z.string().min(1),
      }),
    )
    .default([]),
});

@Injectable()
export class DecisionEngineService {
  constructor(
    private readonly ai: AiService,
    private readonly contextEngine: ContextEngineService,
    private readonly impactAnalysis: ImpactAnalysisService,
    @Optional() private readonly feedbackLearning?: FeedbackLearningService,
    @Optional() private readonly changeUnderstanding?: ChangeUnderstandingService,
  ) {}

  /**
   * Evaluates a prepared context bundle (with optional impact report and deterministic checks)
   * and produces evidence-backed findings, score, and explainable recommendation.
   */
  async evaluate(
    input: DecisionEvaluationInput,
    scoringConfig?: ScoringConfig,
  ): Promise<PrDecisionReport> {
    const deterministicFindings = runDeterministicEvaluation(input);
    const understandingSvc =
      this.changeUnderstanding ?? new ChangeUnderstandingService(this.ai);
    const understandingRes = await understandingSvc.analyze(
      input.contextBundle,
      input.impactReport,
    );

    const skipFollowupAi =
      understandingRes.partialFailure?.code === 'AI_RATE_LIMITED' ||
      understandingRes.partialFailure?.code === 'AI_PROVIDER_TIMEOUT' ||
      understandingRes.partialFailure?.code === 'AI_PROVIDER_ERROR';

    const findingsRes = skipFollowupAi
      ? { aiFindings: [], aiUsed: false }
      : await this.runOptionalAiReasoning(
          input.contextBundle,
          understandingRes.understanding,
        );

    const aiUsed = understandingRes.aiUsed || findingsRes.aiUsed;

    const mergedFindings = this.deduplicateFindings([
      ...deterministicFindings,
      ...findingsRes.aiFindings,
    ]);

    const activeCalibrations = this.feedbackLearning
      ? await this.feedbackLearning.listActiveCalibrations(
          input.contextBundle.repositoryId,
        )
      : [];

    const { calibratedFindings, calibrationNotes } = this.applyCalibrations(
      mergedFindings,
      activeCalibrations,
    );

    const scored = scoreDecisionEvaluation({
      findings: calibratedFindings,
      contextBundle: input.contextBundle,
      impactReport: input.impactReport,
      deterministicChecks: input.deterministicChecks,
      aiUsed,
      config: scoringConfig,
    });

    const changeSummary = this.buildChangeSummary(
      input,
      scored.evaluationCoverage,
      understandingRes.understanding,
    );
    const partialFailures: DecisionPartialFailure[] = [];
    if (understandingRes.partialFailure) {
      partialFailures.push(understandingRes.partialFailure);
    }
    if (findingsRes.aiFailure) {
      partialFailures.push(findingsRes.aiFailure);
    }

    const limitations = [...input.contextBundle.limitations, ...calibrationNotes];
    if (understandingRes.limitation) {
      limitations.push(understandingRes.limitation);
    }
    if (findingsRes.aiLimitation) {
      limitations.push(findingsRes.aiLimitation);
    }
    if (scored.evaluationCoverage.missingVerificationAreas.length > 0) {
      limitations.push(
        `Unverified check areas: ${scored.evaluationCoverage.missingVerificationAreas.join(', ')}.`,
      );
    }

    return {
      prRevisionId: input.contextBundle.prRevisionId,
      repositoryId: input.contextBundle.repositoryId,
      headCommitSha: input.contextBundle.headCommitSha,
      changeSummary,
      findings: calibratedFindings,
      dimensionAssessments: scored.dimensionAssessments,
      score: scored.score,
      recommendation: scored.recommendation,
      blockerOverrideApplied: scored.blockerOverrideApplied,
      blockers: scored.blockers,
      limitations,
      partialFailures,
      contextQuality: input.contextBundle.contextQuality,
      aiUsed,
      evaluationCoverage: scored.evaluationCoverage,
      evaluatedAt: new Date().toISOString(),
    };
  }

  /**
   * Prepares context and impact analysis for a PR revision and runs Decision Engine evaluation.
   */
  async evaluatePrRevision(
    prRevisionId: string,
    options?: {
      deterministicChecks?: DeterministicCheckInput[];
      includeImpactAnalysis?: boolean;
      scoringConfig?: ScoringConfig;
    },
  ): Promise<PrDecisionReport> {
    const contextBundle =
      await this.contextEngine.prepareContextForPrRevision(prRevisionId);

    const includeImpact = options?.includeImpactAnalysis ?? true;
    const impactReport = includeImpact
      ? await this.impactAnalysis.analyzePrRevision(prRevisionId)
      : undefined;

    return this.evaluate(
      {
        contextBundle,
        impactReport,
        deterministicChecks: options?.deterministicChecks,
      },
      options?.scoringConfig,
    );
  }

  private async runOptionalAiReasoning(
    bundle: PreparedContextBundle,
    understanding?: AiChangeUnderstanding,
  ): Promise<{
    aiFindings: ReviewFinding[];
    aiUsed: boolean;
    aiFailure?: DecisionPartialFailure;
    aiLimitation?: string;
  }> {
    if (!this.ai.isAvailable()) {
      return { aiFindings: [], aiUsed: false };
    }

    const knownFiles = new Set(
      bundle.items
        .map((i) => i.filePath)
        .filter((p): p is string => Boolean(p)),
    );

    const understandingSection = understanding
      ? [
          `Technical Summary: ${understanding.technicalSummary}`,
          `Modified Contracts: ${understanding.modifiedContracts.map((c) => `${c.area}:${c.name} (${c.changeSummary})`).join('; ') || 'none'}`,
          `Risk Hypotheses: ${understanding.riskHypotheses.join('; ') || 'none'}`,
        ].join('\n')
      : '';

    const windows = partitionBundleByBatches(bundle, 6);
    const collectedFindings: ReviewFinding[] = [];
    let anySucceeded = false;

    try {
      for (const window of windows) {
        const contextPreview = window.items
          .slice(0, 24)
          .map(
            (item) =>
              `[${item.sourceType}] ${item.filePath ?? item.sourceId} (${item.retrievalReason})\n${item.content.slice(0, 2800)}`,
          )
          .join('\n---\n');

        const windowHeader =
          windows.length > 1
            ? `Batch Window ${window.windowIndex + 1}/${windows.length} (batches ${window.batchIndices.join(', ')})`
            : '';

        const result = await this.ai.reasonStructured(
          {
            systemPrompt: [
              'You are a careful code reviewer.',
              'Return strict JSON matching: { "findings": [{ "dimension": "technical_correctness"|"logic_behavior"|"code_quality"|"test_confidence"|"business_compliance"|"change_risk", "severity": "high"|"medium"|"low"|"info", "confidence": "high"|"medium"|"low", "title": string, "description": string, "whyItMatters": string, "filePath": string, "startLine": number (positive integer, omit if unknown), "explanation": string }] }.',
              'Only cite filePaths present in the supplied context. Do not invent build/test results.',
            ].join(' '),
            userPrompt: [
              `Context quality: ${bundle.contextQuality}`,
              `Limitations: ${bundle.limitations.join('; ')}`,
              windowHeader,
              understandingSection,
              `Context items:\n${contextPreview}`,
            ]
              .filter(Boolean)
              .join('\n\n'),
            maxTokens: 1600,
            responseFormat: 'json_object',
          },
          aiFindingsResponseSchema,
        );

        if (!result) {
          continue;
        }
        anySucceeded = true;

        const validated: ReviewFinding[] = (result.data.findings ?? [])
          .filter((f) => knownFiles.has(f.filePath))
          .map((f, idx) => ({
            id: `ai:${bundle.headCommitSha}:w${window.windowIndex}:${idx}:${f.filePath}`,
            dimension: f.dimension,
            classification: 'potential_concern',
            severity: f.severity,
            confidence: f.confidence,
            title: f.title,
            description: f.description,
            whyItMatters: f.whyItMatters,
            evidence: [
              {
                sourceType: 'ai_context_review',
                filePath: f.filePath,
                startLine: f.startLine ?? undefined,
                explanation: f.explanation,
              },
            ],
            origin: 'ai_reasoned',
          }));

        collectedFindings.push(...validated);
      }

      if (!anySucceeded) {
        return {
          aiFindings: [],
          aiUsed: false,
          aiFailure: {
            stage: 'ai_reasoning',
            code: 'AI_INVALID_RESPONSE',
            message:
              'AI provider returned unparseable or schema-invalid output; deterministic results preserved.',
            occurredAt: new Date().toISOString(),
          },
          aiLimitation:
            'AI reasoning returned an invalid response and was omitted; deterministic checks remain preserved.',
        };
      }

      return { aiFindings: collectedFindings, aiUsed: true };
    } catch (err) {
      const code =
        err instanceof AppError
          ? err.code
          : err instanceof Error && err.name === 'TimeoutError'
            ? 'AI_PROVIDER_TIMEOUT'
            : 'AI_REASONING_ERROR';
      const message =
        err instanceof Error ? err.message : 'AI reasoning failed unexpectedly';
      return {
        aiFindings: [],
        aiUsed: false,
        aiFailure: {
          stage: 'ai_reasoning',
          code,
          message,
          occurredAt: new Date().toISOString(),
        },
        aiLimitation:
          'AI reasoning failed and was omitted from this evaluation; deterministic checks remain preserved.',
      };
    }
  }

  private buildChangeSummary(
    input: DecisionEvaluationInput,
    evaluationCoverage: EvaluationCoverage,
    aiUnderstanding?: AiChangeUnderstanding,
  ): ChangeSummary {
    const changedFiles = Array.from(
      new Set(
        input.contextBundle.items
          .filter(
            (i) =>
              (i.sourceType === 'pr_diff' || i.sourceType === 'changed_file') &&
              i.filePath,
          )
          .map((i) => i.filePath!),
      ),
    );
    const prMeta = input.contextBundle.items.find(
      (i) => i.sourceType === 'pr_metadata',
    );

    return {
      changedFilesCount: changedFiles.length,
      changedFiles,
      contextQuality: input.contextBundle.contextQuality,
      affectedComponents: input.impactReport?.affectedComponents ?? [],
      impactedFilesCount: input.impactReport?.summary.impactedFilesCount ?? 0,
      impactedTestsCount: input.impactReport?.summary.impactedTestsCount ?? 0,
      evaluationCoverage,
      ...(aiUnderstanding ? { aiUnderstanding } : {}),
      ...(prMeta ? { prIntent: prMeta.content } : {}),
    };
  }

  private deduplicateFindings(findings: ReviewFinding[]): ReviewFinding[] {
    const seen = new Set<string>();
    const result: ReviewFinding[] = [];
    for (const f of findings) {
      const primary = f.evidence[0];
      const key = `${f.dimension}|${f.title}|${primary?.filePath ?? ''}|${primary?.startLine ?? ''}`;
      if (!seen.has(key)) {
        seen.add(key);
        result.push(f);
      }
    }
    return result;
  }

  private applyCalibrations(
    findings: ReviewFinding[],
    rules: CalibrationRuleRecord[],
  ): { calibratedFindings: ReviewFinding[]; calibrationNotes: string[] } {
    if (rules.length === 0) {
      return { calibratedFindings: findings, calibrationNotes: [] };
    }

    const ruleByKey = new Map(rules.map((r) => [r.ruleKey, r]));
    const calibratedFindings: ReviewFinding[] = [];
    let suppressedCount = 0;
    const appliedRuleKeys = new Set<string>();

    for (const finding of findings) {
      // Never suppress or downgrade critical confirmed blockers or not_verifiable items
      if (
        finding.classification === 'not_verifiable' ||
        (finding.classification === 'confirmed_finding' &&
          finding.severity === 'critical')
      ) {
        calibratedFindings.push(finding);
        continue;
      }

      const key = extractRuleKey(finding.id);
      const rule = ruleByKey.get(key);
      if (!rule) {
        calibratedFindings.push(finding);
        continue;
      }

      appliedRuleKeys.add(key);
      if (rule.action === 'suppress') {
        suppressedCount += 1;
        continue;
      }

      const downgradedSeverity =
        finding.severity === 'high'
          ? 'medium'
          : finding.severity === 'medium'
            ? 'low'
            : finding.severity;
      calibratedFindings.push({
        ...finding,
        severity: downgradedSeverity,
      });
    }

    const calibrationNotes: string[] = [];
    if (appliedRuleKeys.size > 0) {
      calibrationNotes.push(
        `Applied repository calibration rule(s): ${Array.from(appliedRuleKeys).join(', ')} (suppressed ${suppressedCount}).`,
      );
    }

    return { calibratedFindings, calibrationNotes };
  }
}
