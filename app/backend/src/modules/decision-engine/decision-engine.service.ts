import { Injectable, Optional } from '@nestjs/common';
import { AiService } from '../../infrastructure/ai/ai.service';
import { ContextEngineService } from '../context-engine/context-engine.service';
import {
  classifyAiFindingCategory,
  extractRuleKey,
  FeedbackLearningService,
  MISSING_TEST_PATTERN,
} from '../feedback-learning/feedback-learning.service';
import { CalibrationRuleRecord } from '../feedback-learning/feedback-learning.types';
import { ImpactAnalysisService } from '../impact-analysis/impact-analysis.service';
import { PrIntegrationRepository } from '../pr-integration/pr-integration.repository';
import { BehavioralReasoningService, RawAiHypothesisResolution } from './behavioral-reasoning.service';
import { ChangeUnderstandingService } from './change-understanding.service';
import {
  AiChangeUnderstanding,
  ChangeSummary,
  DecisionEvaluationInput,
  DecisionPartialFailure,
  DeterministicCheckInput,
  EvaluationCoverage,
  EvidenceCalibrationMetrics,
  FindingConfidence,
  FindingSeverity,
  PrDecisionReport,
  ReviewFinding,
  RiskHypothesisEvidenceRef,
  RiskHypothesisResolution,
  RiskHypothesisResolutionState,
  ScoreSummary,
  ScoringConfig,
} from './decision-engine.types';
import { FindingEvidenceVerifier } from './finding-evidence-verifier.service';
import { runDeterministicEvaluation } from './deterministic-evaluator';
import {
  normalizeAiFindingDimension,
  scoreDecisionEvaluation,
} from './scoring-model';

const SEVERITY_RANK: Record<FindingSeverity, number> = {
  critical: 5,
  high: 4,
  medium: 3,
  low: 2,
  info: 1,
};

const CONFIDENCE_RANK: Record<FindingConfidence, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

@Injectable()
export class DecisionEngineService {
  constructor(
    private readonly ai: AiService,
    private readonly contextEngine: ContextEngineService,
    private readonly impactAnalysis: ImpactAnalysisService,
    @Optional() private readonly feedbackLearning?: FeedbackLearningService,
    @Optional() private readonly changeUnderstanding?: ChangeUnderstandingService,
    @Optional() private readonly behavioralReasoning?: BehavioralReasoningService,
    @Optional() private readonly evidenceVerifier?: FindingEvidenceVerifier,
    @Optional() private readonly prRepo?: PrIntegrationRepository,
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

    const feedbackNotes = this.feedbackLearning
      ? await this.feedbackLearning.listRecentFeedbackNotes(
          input.contextBundle.repositoryId,
          8,
        )
      : [];

    const skipFollowupAi =
      understandingRes.partialFailure?.code === 'AI_RATE_LIMITED' ||
      understandingRes.partialFailure?.code === 'AI_PROVIDER_TIMEOUT' ||
      understandingRes.partialFailure?.code === 'AI_PROVIDER_ERROR';

    const reasoningSvc =
      this.behavioralReasoning ?? new BehavioralReasoningService(this.ai);
    const findingsRes = skipFollowupAi
      ? {
          aiFindings: [] as ReviewFinding[],
          rawHypothesisResolutions: [] as RawAiHypothesisResolution[],
          aiUsed: false,
          aiFailures: [] as DecisionPartialFailure[],
          aiLimitations: [] as string[],
        }
      : await reasoningSvc.analyze({
          bundle: input.contextBundle,
          understanding: understandingRes.understanding,
          impactReport: input.impactReport,
          feedbackNotes,
        });

    const aiUsed = understandingRes.aiUsed || findingsRes.aiUsed;

    const verifierSvc = this.evidenceVerifier ?? new FindingEvidenceVerifier();
    const verificationRes = await verifierSvc.verifyFindings({
      findings: findingsRes.aiFindings,
      contextBundle: input.contextBundle,
      baseCommitSha: input.baseCommitSha,
    });

    const normalizedAiFindings = verificationRes.findings.map((f) =>
      normalizeAiFindingDimension(f, input.contextBundle.contextQuality),
    );

    const mergedFindings = this.semanticDeduplicateFindings([
      ...deterministicFindings,
      ...normalizedAiFindings,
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

    const riskHypothesisResolutions = this.reconcileRiskHypothesisResolutions({
      understanding: understandingRes.understanding,
      rawResolutions: findingsRes.rawHypothesisResolutions ?? [],
      findings: calibratedFindings,
      contextBundle: input.contextBundle,
      impactReport: input.impactReport,
      behavioralReasoningUsed: findingsRes.aiUsed,
    });

    const scored = scoreDecisionEvaluation({
      findings: calibratedFindings,
      contextBundle: input.contextBundle,
      impactReport: input.impactReport,
      deterministicChecks: input.deterministicChecks,
      aiChangeSummaryUsed: understandingRes.aiUsed,
      aiBehavioralReasoningUsed: findingsRes.aiUsed,
      aiEvidenceVerifiedUsed: findingsRes.aiUsed,
      aiUsed,
      repositoryHasTests: input.repositoryHasTests,
      repositoryTestSuiteConfirmedAbsent:
        input.repositoryTestSuiteConfirmedAbsent,
      config: scoringConfig,
    });

    const changeSummary = this.buildChangeSummary(
      input,
      scored.evaluationCoverage,
      understandingRes.understanding,
      verificationRes.metrics,
      scored.scoreSummary,
      riskHypothesisResolutions,
    );
    const partialFailures: DecisionPartialFailure[] = [];
    if (understandingRes.partialFailure) {
      partialFailures.push(understandingRes.partialFailure);
    }
    partialFailures.push(...findingsRes.aiFailures);

    const limitations = [
      ...input.contextBundle.limitations,
      ...calibrationNotes,
      ...verificationRes.verificationLimitations,
    ];
    if (!scored.scoreSummary.isCompositeMeaningful) {
      limitations.push(scored.scoreSummary.explanation);
    }
    if (understandingRes.limitation) {
      limitations.push(understandingRes.limitation);
    }
    limitations.push(...findingsRes.aiLimitations);
    const unaddressedHypotheses = riskHypothesisResolutions.filter(
      (r) => r.state === 'not_evaluated',
    );
    if (unaddressedHypotheses.length > 0 && findingsRes.aiUsed) {
      limitations.push(
        `${unaddressedHypotheses.length} risk hypothesis(es) omitted explicit behavioral evaluation (${unaddressedHypotheses.map((h) => h.hypothesisId).join(', ')}).`,
      );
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
      scoreSummary: scored.scoreSummary,
      recommendation: scored.recommendation,
      blockerOverrideApplied: scored.blockerOverrideApplied,
      blockers: scored.blockers,
      limitations,
      partialFailures,
      contextQuality: input.contextBundle.contextQuality,
      aiUsed,
      evaluationCoverage: scored.evaluationCoverage,
      evidenceCalibration: verificationRes.metrics,
      ...(riskHypothesisResolutions.length > 0
        ? { riskHypothesisResolutions }
        : {}),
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

    const revision = this.prRepo
      ? await this.prRepo.findRevisionById(prRevisionId)
      : null;

    const includeImpact = options?.includeImpactAnalysis ?? true;
    const impactReport = includeImpact
      ? await this.impactAnalysis.analyzePrRevision(prRevisionId)
      : undefined;

    return this.evaluate(
      {
        contextBundle,
        impactReport,
        baseCommitSha: revision?.baseCommitSha,
        deterministicChecks: options?.deterministicChecks,
      },
      options?.scoringConfig,
    );
  }

  private semanticDeduplicateFindings(
    findings: ReviewFinding[],
  ): ReviewFinding[] {
    const consolidated: ReviewFinding[] = [];

    for (const candidate of findings) {
      const existingIdx = consolidated.findIndex((existing) =>
        this.areOverlappingFindings(existing, candidate),
      );
      if (existingIdx === -1) {
        consolidated.push(candidate);
        continue;
      }

      const existing = consolidated[existingIdx];
      const keepCandidateAsBase =
        existing.origin === 'ai_reasoned' &&
        candidate.origin === 'deterministic' &&
        this.isMissingTestFinding(existing) &&
        this.isMissingTestFinding(candidate);
      const primary = keepCandidateAsBase ? candidate : existing;
      const secondary = keepCandidateAsBase ? existing : candidate;

      const keepSecondarySeverity =
        SEVERITY_RANK[secondary.severity] > SEVERITY_RANK[primary.severity];
      const keepSecondaryConfidence =
        CONFIDENCE_RANK[secondary.confidence] >
        CONFIDENCE_RANK[primary.confidence];

      const mergedEvidence = [...primary.evidence];
      for (const ev of secondary.evidence) {
        const dup = mergedEvidence.some(
          (e) =>
            e.filePath === ev.filePath &&
            e.startLine === ev.startLine &&
            e.sourceType === ev.sourceType,
        );
        if (!dup) {
          mergedEvidence.push(ev);
        }
      }

      const mergedHypothesisIds = Array.from(
        new Set([
          ...(primary.hypothesisIds ?? []),
          ...(secondary.hypothesisIds ?? []),
        ]),
      );

      consolidated[existingIdx] = {
        ...primary,
        classification:
          primary.classification === 'confirmed_finding' ||
          secondary.classification === 'confirmed_finding'
            ? 'confirmed_finding'
            : primary.classification,
        severity: keepSecondarySeverity ? secondary.severity : primary.severity,
        confidence: keepSecondaryConfidence
          ? secondary.confidence
          : primary.confidence,
        focusArea: primary.focusArea ?? secondary.focusArea,
        ...(mergedHypothesisIds.length > 0
          ? { hypothesisIds: mergedHypothesisIds }
          : {}),
        suggestedFix: primary.suggestedFix ?? secondary.suggestedFix,
        verificationQuestion:
          primary.verificationQuestion ?? secondary.verificationQuestion,
        evidence: mergedEvidence,
      };
    }

    return consolidated;
  }

  private buildChangeSummary(
    input: DecisionEvaluationInput,
    evaluationCoverage: EvaluationCoverage,
    aiUnderstanding?: AiChangeUnderstanding,
    evidenceCalibration?: EvidenceCalibrationMetrics,
    scoreSummary?: ScoreSummary,
    riskHypothesisResolutions?: RiskHypothesisResolution[],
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
      ...(riskHypothesisResolutions && riskHypothesisResolutions.length > 0
        ? { riskHypothesisResolutions }
        : {}),
      ...(evidenceCalibration ? { evidenceCalibration } : {}),
      ...(scoreSummary ? { scoreSummary } : {}),
      ...(prMeta ? { prIntent: prMeta.content } : {}),
    };
  }

  private reconcileRiskHypothesisResolutions(params: {
    understanding?: AiChangeUnderstanding;
    rawResolutions: RawAiHypothesisResolution[];
    findings: ReviewFinding[];
    contextBundle: DecisionEvaluationInput['contextBundle'];
    impactReport?: DecisionEvaluationInput['impactReport'];
    behavioralReasoningUsed: boolean;
  }): RiskHypothesisResolution[] {
    const hypotheses = params.understanding?.riskHypotheses ?? [];
    if (hypotheses.length === 0) {
      return [];
    }

    const statePriority: Record<RiskHypothesisResolutionState, number> = {
      confirmed: 4,
      rejected_with_evidence: 3,
      uncertain: 2,
      not_evaluated: 1,
    };

    const knownChangedSymbols = Array.from(
      new Set(params.impactReport?.changedSymbols ?? []),
    );
    const knownImpactedFiles = Array.from(
      new Set(
        (params.impactReport?.impactedItems ?? []).map((i) => i.filePath),
      ),
    );
    const knownImpactedSymbols = Array.from(
      new Set(
        (params.impactReport?.impactedItems ?? [])
          .flatMap((i) => i.evidence.map((e) => e.symbolOrSource))
          .filter(Boolean),
      ),
    );
    const knownBundleFiles = new Set<string>([
      ...params.contextBundle.items
        .map((i) => i.filePath)
        .filter((p): p is string => Boolean(p)),
      ...knownImpactedFiles,
    ]);

    return hypotheses.map((hypothesis, idx) => {
      const hypothesisId = `RH-${idx + 1}`;
      const hypothesisTokens = this.extractRootCauseTokens({
        id: hypothesisId,
        dimension: 'logic_behavior',
        classification: 'potential_concern',
        severity: 'info',
        confidence: 'low',
        title: hypothesis,
        description: '',
        whyItMatters: '',
        evidence: [],
        origin: 'ai_reasoned',
      });

      const matchingRaw = params.rawResolutions.filter(
        (r) => r.hypothesisId.toUpperCase() === hypothesisId,
      );
      matchingRaw.sort(
        (a, b) => statePriority[b.state] - statePriority[a.state],
      );
      const primaryRaw = matchingRaw[0];

      // Collect surviving linked findings (explicit hypothesisIds link or strong symbol/token match)
      const linkedFindings = params.findings.filter((f) => {
        if (f.classification === 'not_verifiable') {
          return false;
        }
        if (f.hypothesisIds?.includes(hypothesisId)) {
          return true;
        }
        if (f.origin !== 'ai_reasoned' || hypothesisTokens.size === 0) {
          return false;
        }
        const fTokens = this.extractRootCauseTokens(f);
        let shared = 0;
        for (const t of hypothesisTokens) {
          if (fTokens.has(t)) shared += 1;
        }
        return shared >= 2;
      });

      const evidenceReferences: RiskHypothesisEvidenceRef[] = [];
      const seenEvKey = new Set<string>();
      const pushEvidence = (ref: RiskHypothesisEvidenceRef) => {
        const key = `${ref.filePath}:${ref.startLine ?? ''}:${ref.symbolName ?? ''}`;
        if (!seenEvKey.has(key)) {
          seenEvKey.add(key);
          evidenceReferences.push(ref);
        }
      };

      for (const f of linkedFindings) {
        for (const ev of f.evidence) {
          if (ev.filePath && knownBundleFiles.has(ev.filePath)) {
            pushEvidence({
              filePath: ev.filePath,
              ...(ev.startLine ? { startLine: ev.startLine } : {}),
              ...(ev.symbolName ? { symbolName: ev.symbolName } : {}),
              ...(ev.snippet ? { snippet: ev.snippet } : {}),
              explanation: ev.explanation,
            });
          }
        }
      }
      for (const raw of matchingRaw) {
        if (raw.filePath && knownBundleFiles.has(raw.filePath)) {
          pushEvidence({
            filePath: raw.filePath,
            ...(raw.startLine ? { startLine: raw.startLine } : {}),
            ...(raw.symbolName ? { symbolName: raw.symbolName } : {}),
            ...(raw.snippet ? { snippet: raw.snippet } : {}),
            explanation: raw.explanation,
          });
        }
      }

      const verificationQuestions = Array.from(
        new Set([
          ...matchingRaw
            .map((r) => r.verificationQuestion)
            .filter((q): q is string => Boolean(q)),
          ...linkedFindings
            .map((f) => f.verificationQuestion)
            .filter((q): q is string => Boolean(q)),
        ]),
      );

      // Link relevant changedSymbols, impactedSymbols, and impactedFiles
      const matchedChangedSymbols = knownChangedSymbols.filter((sym) =>
        hypothesis.toLowerCase().includes(sym.toLowerCase()) ||
        matchingRaw.some((r) => r.symbolName === sym) ||
        linkedFindings.some((f) =>
          f.evidence.some((e) => e.symbolName === sym),
        ),
      );
      const matchedImpactedFiles = Array.from(
        new Set([
          ...evidenceReferences
            .map((e) => e.filePath)
            .filter((fp) => knownImpactedFiles.includes(fp)),
          ...knownImpactedFiles.filter((fp) => {
            const base = fp.split('/').pop()?.replace(/\.[^.]+$/, '') ?? '';
            return base.length >= 4 && hypothesis.toLowerCase().includes(base.toLowerCase());
          }),
        ]),
      );
      const matchedImpactedSymbols = knownImpactedSymbols.filter((sym) =>
        matchedImpactedFiles.length > 0 ||
        hypothesis.toLowerCase().includes(sym.toLowerCase()),
      );

      let finalState: RiskHypothesisResolutionState;
      let confidence: FindingConfidence;
      let rationale: string;

      if (!params.behavioralReasoningUsed) {
        finalState = 'not_evaluated';
        confidence = 'low';
        rationale =
          'Behavioral reasoning did not complete for this risk hypothesis (AI provider unavailable or failed).';
      } else if (!primaryRaw) {
        if (linkedFindings.length > 0) {
          finalState = 'uncertain';
          confidence = 'medium';
          rationale = `AI passes did not return an explicit ${hypothesisId} verdict, but ${linkedFindings.length} related finding(s) remain under review.`;
        } else {
          finalState = 'not_evaluated';
          confidence = 'low';
          rationale = `Behavioral reasoning omitted an explicit evaluation for ${hypothesisId}.`;
        }
      } else if (primaryRaw.state === 'confirmed') {
        if (linkedFindings.length > 0 || evidenceReferences.length > 0) {
          finalState = 'confirmed';
          confidence = primaryRaw.confidence;
          rationale = primaryRaw.explanation;
        } else {
          finalState = 'uncertain';
          confidence = 'low';
          rationale = `AI marked ${hypothesisId} confirmed without surviving verified source evidence or findings; downgraded to uncertain.`;
        }
      } else if (primaryRaw.state === 'rejected_with_evidence') {
        if (evidenceReferences.length > 0) {
          finalState = 'rejected_with_evidence';
          confidence = primaryRaw.confidence;
          rationale = primaryRaw.explanation;
        } else {
          finalState = 'uncertain';
          confidence = 'low';
          rationale = `AI rejected ${hypothesisId} without citing a verified source file in context; downgraded to uncertain.`;
        }
      } else {
        finalState = primaryRaw.state;
        confidence = primaryRaw.confidence;
        rationale = primaryRaw.explanation;
      }

      return {
        hypothesisId,
        hypothesis,
        state: finalState,
        confidence,
        changedSymbols:
          matchedChangedSymbols.length > 0
            ? matchedChangedSymbols
            : knownChangedSymbols.slice(0, 5),
        impactedSymbols: matchedImpactedSymbols.slice(0, 8),
        impactedFiles: matchedImpactedFiles.slice(0, 8),
        evidenceReferences,
        resultingFindingIds: linkedFindings.map((f) => f.id),
        verificationQuestions,
        rationale,
      };
    });
  }

  private areOverlappingFindings(a: ReviewFinding, b: ReviewFinding): boolean {
    const evA = a.evidence[0];
    const evB = b.evidence[0];
    if (a.origin === 'deterministic' && b.origin === 'deterministic') {
      return (
        a.id === b.id ||
        (a.dimension === b.dimension &&
          a.title === b.title &&
          (evA?.filePath ?? '') === (evB?.filePath ?? '') &&
          (evA?.startLine ?? null) === (evB?.startLine ?? null))
      );
    }

    if (
      this.isMissingTestFinding(a) &&
      this.isMissingTestFinding(b) &&
      this.haveOverlappingEvidenceFiles(a, b)
    ) {
      return true;
    }

    const sameFileNearLine =
      Boolean(evA?.filePath && evB?.filePath && evA.filePath === evB.filePath) &&
      Boolean(evA?.startLine && evB?.startLine) &&
      Math.abs((evA?.startLine ?? 0) - (evB?.startLine ?? 0)) <= 3;

    if (sameFileNearLine && this.areSemanticallyOverlapping(a, b)) {
      return true;
    }

    const crossSourceSameIssue =
      a.origin !== b.origin &&
      Boolean(evA?.filePath && evB?.filePath && evA.filePath === evB.filePath) &&
      (!evA?.startLine ||
        !evB?.startLine ||
        Math.abs(evA.startLine - evB.startLine) <= 3) &&
      this.hasMeaningfulTitleOverlap(a.title, b.title, 0.5);

    if (crossSourceSameIssue) {
      return true;
    }

    return (
      a.dimension === b.dimension &&
      (evA?.filePath ?? '') === (evB?.filePath ?? '') &&
      (evA?.startLine ?? null) === (evB?.startLine ?? null) &&
      this.titleOverlap(a.title, b.title) >= 0.85
    );
  }

  private areSemanticallyOverlapping(
    a: ReviewFinding,
    b: ReviewFinding,
  ): boolean {
    if (this.hasMeaningfulTitleOverlap(a.title, b.title, 0.45)) {
      return true;
    }

    const rootOverlap = this.countSharedRootCauseTokens(a, b);
    const sameFocusOrUnset =
      !a.focusArea || !b.focusArea || a.focusArea === b.focusArea;

    if (!sameFocusOrUnset) {
      return rootOverlap >= 3;
    }

    const catA = classifyAiFindingCategory({
      focusArea: a.focusArea,
      dimension: a.dimension,
      title: a.title,
    });
    const catB = classifyAiFindingCategory({
      focusArea: b.focusArea,
      dimension: b.dimension,
      title: b.title,
    });
    const genericBuckets = new Set([
      'general',
      'logic_behavior',
      'technical_correctness',
      'code_quality',
    ]);

    if (catA === catB && !genericBuckets.has(catA) && rootOverlap >= 1) {
      return true;
    }

    return rootOverlap >= 2;
  }

  private countSharedRootCauseTokens(
    a: ReviewFinding,
    b: ReviewFinding,
  ): number {
    const tokensA = this.extractRootCauseTokens(a);
    const tokensB = this.extractRootCauseTokens(b);
    let count = 0;
    for (const token of tokensA) {
      if (tokensB.has(token)) {
        count += 1;
      }
    }
    return count;
  }

  private extractRootCauseTokens(finding: ReviewFinding): Set<string> {
    const stopWords = new Set([
      'this',
      'that',
      'with',
      'from',
      'into',
      'when',
      'where',
      'which',
      'there',
      'their',
      'without',
      'using',
      'used',
      'should',
      'could',
      'would',
      'because',
      'might',
      'potential',
      'missing',
      'invalid',
      'change',
      'changes',
      'changed',
      'method',
      'function',
      'class',
      'file',
      'code',
      'line',
      'null',
      'value',
      'values',
      'record',
      'records',
      'service',
      'handler',
      'endpoint',
      'return',
      'returns',
      'check',
      'checks',
      'error',
      'logic',
      'data',
      'may',
      'not',
      'are',
      'for',
      'the',
      'and',
      'caller',
      'callers',
      'use',
      'uses',
      'new',
      'old',
      'can',
      'has',
      'had',
      'was',
      'via',
      'one',
      'two',
      'all',
    ]);
    const text = [
      finding.title,
      finding.description,
      finding.evidence[0]?.explanation ?? '',
      finding.evidence[0]?.symbolName ?? '',
    ].join(' ');
    return new Set(
      text
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3 && !stopWords.has(w)),
    );
  }

  private hasMeaningfulTitleOverlap(
    titleA: string,
    titleB: string,
    threshold: number,
  ): boolean {
    const wordsA = this.extractTitleWords(titleA);
    const wordsB = this.extractTitleWords(titleB);
    if (wordsA.size === 0 || wordsB.size === 0) {
      return titleA.toLowerCase() === titleB.toLowerCase();
    }
    let intersection = 0;
    for (const w of wordsA) {
      if (wordsB.has(w)) intersection += 1;
    }
    if (intersection < 2 && !(wordsA.size === 1 && wordsB.size === 1)) {
      return false;
    }
    return intersection / Math.min(wordsA.size, wordsB.size) >= threshold;
  }

  private isMissingTestFinding(finding: ReviewFinding): boolean {
    if (finding.id.startsWith('det-tests-missing:')) {
      return true;
    }
    if (
      finding.dimension !== 'test_confidence' &&
      finding.focusArea !== 'test_confidence'
    ) {
      return false;
    }
    return MISSING_TEST_PATTERN.test(`${finding.title} ${finding.description}`);
  }

  private haveOverlappingEvidenceFiles(
    a: ReviewFinding,
    b: ReviewFinding,
  ): boolean {
    const filesA = new Set(
      a.evidence.map((e) => e.filePath).filter((p): p is string => Boolean(p)),
    );
    const filesB = new Set(
      b.evidence.map((e) => e.filePath).filter((p): p is string => Boolean(p)),
    );
    if (filesA.size === 0 || filesB.size === 0) {
      return true;
    }
    for (const file of filesA) {
      if (filesB.has(file)) {
        return true;
      }
    }
    return false;
  }

  private extractTitleWords(title: string): Set<string> {
    return new Set(
      title
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3),
    );
  }

  private titleOverlap(titleA: string, titleB: string): number {
    const wordsA = this.extractTitleWords(titleA);
    const wordsB = this.extractTitleWords(titleB);
    if (wordsA.size === 0 || wordsB.size === 0) {
      return titleA.toLowerCase() === titleB.toLowerCase() ? 1 : 0;
    }
    let intersection = 0;
    for (const w of wordsA) {
      if (wordsB.has(w)) intersection += 1;
    }
    return intersection / Math.min(wordsA.size, wordsB.size);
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

      const key = extractRuleKey(finding.id, {
        focusArea: finding.focusArea,
        dimension: finding.dimension,
        title: finding.title,
      });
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
