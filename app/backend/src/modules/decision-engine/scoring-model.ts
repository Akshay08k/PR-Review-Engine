import {
  ContextQualityTier,
  PreparedContextBundle,
} from '../context-engine/context-engine.types';
import { ImpactAnalysisReport } from '../impact-analysis/impact-analysis.types';
import {
  DeterministicCheckInput,
  DimensionAssessment,
  DimensionStatus,
  EvaluationCoverage,
  EvaluationDimension,
  FindingClassification,
  FindingSeverity,
  ReviewFinding,
  ReviewRecommendation,
  ScoreSummary,
  ScoringConfig,
  TestExecutionState,
  TestSuiteDetectionState,
} from './decision-engine.types';

const SECURITY_AUTH_PATTERN =
  /\b(authoriz|permission|role|tenant|access\s+control|privilege|ownership|credential|secret|injection|xss|csrf|sql)\b/i;
const TEST_GAP_PATTERN =
  /\b(?:missing|no|lack(?:s|ing)?|without|absent|insufficient)\s+(?:(?:matching|automated|unit|integration|regression|e2e|functional|sufficient|any|adequate|associated|corresponding|related|new|existing|meaningful)\s+){0,4}tests?(?:\s+coverage)?\b|\b(?:untested|test\s+gap|missing\s+test\s+coverage)\b/i;
const BLAST_RADIUS_PATTERN =
  /\b(blast\s+radius|affected\s+components|transitive|ripple|module\s+scope)\b/i;
const CODE_STYLE_PATTERN =
  /\b(console\.log|todo|fixme|lint|unused|formatting|naming)\b/i;

/**
 * Deterministically normalizes AI-reasoned finding dimensions at the application boundary
 * so identical findings/evidence cannot shift aggregate scores across arbitrary LLM dimension picks,
 * and AI cannot route actionable concerns into unevaluated business_compliance under non-rich context.
 */
export function resolveCanonicalAiDimension(
  finding: Pick<
    ReviewFinding,
    'origin' | 'classification' | 'dimension' | 'focusArea' | 'title' | 'description'
  >,
  contextQuality: ContextQualityTier,
): EvaluationDimension {
  if (
    finding.origin !== 'ai_reasoned' ||
    finding.classification === 'not_verifiable'
  ) {
    return finding.dimension;
  }

  if (
    contextQuality === 'rich' &&
    finding.dimension === 'business_compliance'
  ) {
    return 'business_compliance';
  }

  const combinedText = `${finding.title} ${finding.description}`;

  if (finding.focusArea) {
    if (finding.focusArea === 'security_authorization') {
      return 'technical_correctness';
    }
    if (
      finding.focusArea === 'test_confidence' ||
      TEST_GAP_PATTERN.test(combinedText)
    ) {
      return 'test_confidence';
    }
    if (finding.focusArea === 'caller_contract_compatibility') {
      return BLAST_RADIUS_PATTERN.test(combinedText)
        ? 'change_risk'
        : 'logic_behavior';
    }
    if (
      finding.focusArea === 'data_integrity' ||
      finding.focusArea === 'logic_edge_cases'
    ) {
      if (
        finding.dimension === 'code_quality' &&
        CODE_STYLE_PATTERN.test(combinedText)
      ) {
        return 'code_quality';
      }
      return 'logic_behavior';
    }
  }

  // When no focusArea is supplied, still prevent actionable AI concerns from
  // escaping into unevaluated business_compliance under non-rich context.
  if (
    finding.dimension !== 'technical_correctness' &&
    finding.dimension !== 'logic_behavior' &&
    finding.dimension !== 'code_quality' &&
    finding.dimension !== 'test_confidence' &&
    finding.dimension !== 'change_risk'
  ) {
    if (SECURITY_AUTH_PATTERN.test(combinedText)) {
      return 'technical_correctness';
    }
    if (TEST_GAP_PATTERN.test(combinedText)) {
      return 'test_confidence';
    }
    if (BLAST_RADIUS_PATTERN.test(combinedText)) {
      return 'change_risk';
    }
    if (CODE_STYLE_PATTERN.test(combinedText)) {
      return 'code_quality';
    }
    return 'logic_behavior';
  }

  return finding.dimension;
}

export function normalizeAiFindingDimension(
  finding: ReviewFinding,
  contextQuality: ContextQualityTier,
): ReviewFinding {
  const canonicalDimension = resolveCanonicalAiDimension(
    finding,
    contextQuality,
  );
  if (canonicalDimension === finding.dimension) {
    return finding;
  }
  return {
    ...finding,
    dimension: canonicalDimension,
  };
}

/**
 * Initial candidate validity threshold: at least 45% of weighted rubric dimensions
 * must be backed by execution-verified evidence before publishing an aggregate numeric score.
 */
export const MINIMUM_SCORE_WEIGHT_THRESHOLD = 0.45;

const DEFAULT_WEIGHTS: Record<EvaluationDimension, number> = {
  technical_correctness: 0.25,
  logic_behavior: 0.2,
  code_quality: 0.15,
  test_confidence: 0.2,
  business_compliance: 0.1,
  change_risk: 0.1,
};

const CONFIRMED_DEDUCTIONS: Record<FindingSeverity, number> = {
  critical: 50,
  high: 30,
  medium: 15,
  low: 5,
  info: 0,
};

const CONCERN_DEDUCTIONS: Record<FindingSeverity, number> = {
  critical: 30,
  high: 20,
  medium: 10,
  low: 4,
  info: 0,
};

function deductionForFinding(finding: ReviewFinding): number {
  if (finding.classification === 'not_verifiable') {
    return 0;
  }
  return finding.classification === 'confirmed_finding'
    ? CONFIRMED_DEDUCTIONS[finding.severity]
    : CONCERN_DEDUCTIONS[finding.severity];
}

export function computeEvaluationCoverage(params: {
  contextBundle: PreparedContextBundle;
  impactReport?: ImpactAnalysisReport;
  deterministicChecks?: DeterministicCheckInput[];
  aiChangeSummaryUsed?: boolean;
  aiBehavioralReasoningUsed?: boolean;
  aiEvidenceVerifiedUsed?: boolean;
  aiUsed?: boolean;
  repositoryHasTests?: boolean;
  repositoryTestSuiteConfirmedAbsent?: boolean;
}): EvaluationCoverage {
  const checks = params.deterministicChecks ?? [];
  const isExecuted = (c: DeterministicCheckInput): boolean =>
    (c.executionStatus ?? 'executed') === 'executed';

  const build = checks.some((c) => c.category === 'build' && isExecuted(c));
  const typecheck = checks.some(
    (c) => c.category === 'typecheck' && isExecuted(c),
  );
  const lint = checks.some((c) => c.category === 'lint' && isExecuted(c));
  const executedTestChecks = checks.filter(
    (c) => c.category === 'test' && isExecuted(c),
  );
  const test = executedTestChecks.length > 0;
  const trustedCiEvidence = executedTestChecks.some(
    (c) => c.source === 'trusted_ci',
  );
  const infraUnavailable = checks.some(
    (c) =>
      c.category === 'test' &&
      c.executionStatus === 'infrastructure_unavailable',
  );
  const testExplicitNotExecuted = checks.some(
    (c) => c.category === 'test' && c.executionStatus === 'not_executed',
  );
  const staticAnalysis = checks.some(
    (c) => c.category === 'static_analysis' && isExecuted(c),
  );
  const diffPatternScan = params.contextBundle.items.some(
    (i) => i.sourceType === 'pr_diff',
  );
  const impactGraphAnalysis = Boolean(params.impactReport);
  const hasRelatedTestsInContext = params.contextBundle.items.some(
    (i) => i.sourceType === 'related_test',
  );
  const hasImpactedTests = (params.impactReport?.impactedTests.length ?? 0) > 0;

  const testSuiteState: TestSuiteDetectionState =
    test ||
    hasRelatedTestsInContext ||
    hasImpactedTests ||
    params.repositoryHasTests
      ? 'tests_identified'
      : params.repositoryTestSuiteConfirmedAbsent
        ? 'no_test_suite_confirmed'
        : 'no_test_suite_positively_identified';

  let testExecutionState: TestExecutionState;
  if (executedTestChecks.length > 0) {
    const allPassed = executedTestChecks.every((c) => c.passed);
    testExecutionState = trustedCiEvidence
      ? allPassed
        ? 'trusted_ci_passed'
        : 'trusted_ci_failed'
      : allPassed
        ? 'passed'
        : 'failed';
  } else if (infraUnavailable) {
    testExecutionState = 'infrastructure_unavailable';
  } else if (testExplicitNotExecuted || testSuiteState === 'tests_identified') {
    testExecutionState = 'not_executed';
  } else {
    testExecutionState = 'not_attempted';
  }

  const aiChangeSummary = Boolean(params.aiChangeSummaryUsed ?? false);
  const aiBehavioralReasoning = Boolean(
    params.aiBehavioralReasoningUsed ?? params.aiUsed ?? false,
  );
  // Behavioral reasoning coverage must never be inflated by summary-only AI
  const aiReasoning = aiBehavioralReasoning;
  const aiEvidenceVerification = Boolean(
    params.aiEvidenceVerifiedUsed ?? aiBehavioralReasoning,
  );
  const deterministicAnalysis =
    diffPatternScan || build || typecheck || lint || staticAnalysis;
  const executionVerification = build || typecheck || test;

  const missingVerificationAreas: string[] = [];
  if (!build && !typecheck) {
    missingVerificationAreas.push('build/typecheck execution');
  }
  if (!test) {
    missingVerificationAreas.push(
      testExecutionState === 'infrastructure_unavailable'
        ? 'automated test execution (infrastructure unavailable)'
        : 'automated test execution',
    );
  }
  if (!lint && !staticAnalysis) {
    missingVerificationAreas.push('lint/static-analysis execution');
  }
  if (!aiChangeSummary) {
    missingVerificationAreas.push('AI change summary');
  }
  if (!aiBehavioralReasoning) {
    missingVerificationAreas.push('AI behavioral reasoning');
  }

  const hasPassingTestExecution =
    test && executedTestChecks.every((c) => c.passed);
  const sufficientForApproval =
    hasPassingTestExecution &&
    (build ||
      typecheck ||
      lint ||
      staticAnalysis ||
      aiBehavioralReasoning ||
      diffPatternScan);

  return {
    build,
    typecheck,
    lint,
    test,
    staticAnalysis,
    aiReasoning,
    aiChangeSummary,
    aiBehavioralReasoning,
    aiEvidenceVerification,
    deterministicAnalysis,
    executionVerification,
    evidenceCategories: {
      static: diffPatternScan || impactGraphAnalysis || staticAnalysis || lint,
      execution: build || typecheck || lint || test,
      reasoning: aiBehavioralReasoning,
    },
    testSuiteState,
    testExecutionState,
    trustedCiEvidence,
    diffPatternScan,
    impactGraphAnalysis,
    sufficientForApproval,
    missingVerificationAreas,
  };
}

function classifyRecommendation(
  score: number,
  findings: ReviewFinding[],
  blockerOverrideApplied: boolean,
  evaluationCoverage: EvaluationCoverage,
): ReviewRecommendation {
  if (blockerOverrideApplied) {
    return 'request_changes';
  }
  const hasHighConfirmed = findings.some(
    (f) => f.classification === 'confirmed_finding' && f.severity === 'high',
  );
  if (hasHighConfirmed) {
    return 'request_changes';
  }

  const hasUnresolvedHighOrCriticalConcern = findings.some(
    (f) =>
      f.classification === 'potential_concern' &&
      (f.severity === 'critical' || f.severity === 'high'),
  );
  if (
    hasUnresolvedHighOrCriticalConcern ||
    !evaluationCoverage.sufficientForApproval
  ) {
    return 'needs_review';
  }

  if (score < 60) {
    return 'request_changes';
  }
  if (score < 80) {
    return 'needs_review';
  }
  const hasActionableRemarks = findings.some(
    (f) => f.classification !== 'not_verifiable',
  );
  return hasActionableRemarks ? 'approve_with_comments' : 'approve';
}

function evaluateStandardDimension(params: {
  actionableCount: number;
  totalDeduction: number;
  hasExecutionCheck: boolean;
  hasFullCheck: boolean;
  hasPartialSignal: boolean;
  fullLabel: string;
  partialLabel: string;
  unverifiedLabel: string;
}): { status: DimensionStatus; score: number | null; rationale: string } {
  if (!params.hasExecutionCheck) {
    if (!params.hasPartialSignal) {
      return {
        status: 'not_evaluated',
        score: null,
        rationale: `Not evaluated: ${params.unverifiedLabel}`,
      };
    }
    const suffix =
      params.actionableCount > 0
        ? ` ${params.actionableCount} concern(s) identified without execution verification.`
        : '';
    return {
      status: 'partially_evaluated',
      score: null,
      rationale: `Partially evaluated (${params.unverifiedLabel}).${suffix}`,
    };
  }

  const status: DimensionStatus = params.hasFullCheck
    ? 'evaluated'
    : 'partially_evaluated';
  const score = Math.max(0, Math.min(100, 100 - params.totalDeduction));
  const prefix =
    status === 'evaluated' ? params.fullLabel : params.partialLabel;
  const suffix =
    params.actionableCount === 0
      ? 'No defects or concerns identified from executed checks.'
      : `${params.actionableCount} finding(s) or concern(s) affected this dimension.`;

  return {
    status,
    score,
    rationale: `${prefix}: ${suffix}`,
  };
}

/**
 * Evaluates category scores, aggregate score, and recommendation using a hybrid model
 * that keeps Static, Execution, and Reasoning evidence distinct, avoids numeric scores
 * when execution evidence is absent, routes unverified PRs to needs_review, and enforces
 * confirmed critical blockers independently of aggregate score.
 */
export function scoreDecisionEvaluation(params: {
  findings: ReviewFinding[];
  contextBundle: PreparedContextBundle;
  impactReport?: ImpactAnalysisReport;
  deterministicChecks?: DeterministicCheckInput[];
  aiChangeSummaryUsed?: boolean;
  aiBehavioralReasoningUsed?: boolean;
  aiEvidenceVerifiedUsed?: boolean;
  aiUsed?: boolean;
  repositoryHasTests?: boolean;
  repositoryTestSuiteConfirmedAbsent?: boolean;
  config?: ScoringConfig;
}): {
  dimensionAssessments: DimensionAssessment[];
  score: number | null;
  scoreSummary: ScoreSummary;
  recommendation: ReviewRecommendation;
  blockerOverrideApplied: boolean;
  blockers: ReviewFinding[];
  evaluationCoverage: EvaluationCoverage;
} {
  const weights = { ...DEFAULT_WEIGHTS, ...(params.config?.weights ?? {}) };
  const evaluationCoverage = computeEvaluationCoverage({
    contextBundle: params.contextBundle,
    impactReport: params.impactReport,
    deterministicChecks: params.deterministicChecks,
    aiChangeSummaryUsed: params.aiChangeSummaryUsed,
    aiBehavioralReasoningUsed: params.aiBehavioralReasoningUsed,
    aiEvidenceVerifiedUsed: params.aiEvidenceVerifiedUsed,
    aiUsed: params.aiUsed,
    repositoryHasTests: params.repositoryHasTests,
    repositoryTestSuiteConfirmedAbsent:
      params.repositoryTestSuiteConfirmedAbsent,
  });
  const aiBehavioralRan = Boolean(evaluationCoverage.aiBehavioralReasoning);

  const allDimensions: EvaluationDimension[] = [
    'technical_correctness',
    'logic_behavior',
    'code_quality',
    'test_confidence',
    'business_compliance',
    'change_risk',
  ];

  const dimensionAssessments: DimensionAssessment[] = [];

  const normalizedFindings = params.findings.map((f) =>
    normalizeAiFindingDimension(f, params.contextBundle.contextQuality),
  );

  for (const dimension of allDimensions) {
    const dimFindings = normalizedFindings.filter(
      (f) => f.dimension === dimension,
    );
    const actionableCount = dimFindings.filter(
      (f) => f.classification !== ('not_verifiable' as FindingClassification),
    ).length;
    const totalDeduction = dimFindings.reduce(
      (sum, f) => sum + deductionForFinding(f),
      0,
    );

    if (dimension === 'business_compliance') {
      const hasOnlyNotVerifiable =
        dimFindings.length > 0 &&
        dimFindings.every((f) => f.classification === 'not_verifiable');
      if (hasOnlyNotVerifiable || params.contextBundle.contextQuality !== 'rich') {
        dimensionAssessments.push({
          dimension,
          status: 'not_evaluated',
          score: null,
          rationale:
            actionableCount > 0
              ? `Not evaluated: no linked business requirement or acceptance criteria available; ${actionableCount} actionable concern(s) flagged under this dimension still inform the primary recommendation.`
              : 'Not evaluated: no linked business requirement or acceptance criteria available (no requirement verification performed).',
        });
        continue;
      }
      dimensionAssessments.push({
        dimension,
        status: evaluationCoverage.aiReasoning
          ? 'evaluated'
          : 'partially_evaluated',
        score: Math.max(0, Math.min(100, 100 - totalDeduction)),
        rationale:
          actionableCount === 0
            ? 'No compliance concerns identified from linked requirement context.'
            : `${actionableCount} compliance finding(s) affected this dimension.`,
      });
      continue;
    }

    if (dimension === 'technical_correctness') {
      const evaluated = evaluateStandardDimension({
        actionableCount,
        totalDeduction,
        hasExecutionCheck:
          evaluationCoverage.build ||
          evaluationCoverage.typecheck ||
          evaluationCoverage.staticAnalysis,
        hasFullCheck:
          (evaluationCoverage.build || evaluationCoverage.typecheck) &&
          (evaluationCoverage.staticAnalysis ||
            aiBehavioralRan ||
            (evaluationCoverage.build && evaluationCoverage.typecheck)),
        hasPartialSignal:
          evaluationCoverage.diffPatternScan || aiBehavioralRan,
        fullLabel: 'Evaluated',
        partialLabel: 'Partially evaluated',
        unverifiedLabel:
          'no build, typecheck, or static analysis executed',
      });
      dimensionAssessments.push({ dimension, ...evaluated });
      continue;
    }

    if (dimension === 'logic_behavior') {
      const evaluated = evaluateStandardDimension({
        actionableCount,
        totalDeduction,
        hasExecutionCheck:
          aiBehavioralRan &&
          (evaluationCoverage.test || evaluationCoverage.staticAnalysis),
        hasFullCheck: aiBehavioralRan && evaluationCoverage.test,
        hasPartialSignal:
          evaluationCoverage.diffPatternScan ||
          aiBehavioralRan ||
          evaluationCoverage.staticAnalysis,
        fullLabel: 'Evaluated',
        partialLabel: 'Partially evaluated',
        unverifiedLabel: aiBehavioralRan
          ? 'AI behavioral reasoning ran, but no automated test or static execution verified runtime behavior'
          : 'no AI behavioral reasoning or test execution verified logic behavior',
      });
      dimensionAssessments.push({ dimension, ...evaluated });
      continue;
    }

    if (dimension === 'code_quality') {
      const evaluated = evaluateStandardDimension({
        actionableCount,
        totalDeduction,
        hasExecutionCheck:
          evaluationCoverage.lint || evaluationCoverage.staticAnalysis,
        hasFullCheck:
          (evaluationCoverage.lint || evaluationCoverage.staticAnalysis) &&
          aiBehavioralRan,
        hasPartialSignal:
          evaluationCoverage.diffPatternScan || aiBehavioralRan,
        fullLabel: 'Evaluated',
        partialLabel: 'Partially evaluated',
        unverifiedLabel: 'no linter or static analysis executed',
      });
      dimensionAssessments.push({ dimension, ...evaluated });
      continue;
    }

    if (dimension === 'test_confidence') {
      if (evaluationCoverage.test) {
        const finalScore = Math.max(0, Math.min(100, 100 - totalDeduction));
        const sourceNote = evaluationCoverage.trustedCiEvidence
          ? 'trusted CI test check'
          : 'automated test check';
        dimensionAssessments.push({
          dimension,
          status: 'evaluated',
          score: finalScore,
          rationale:
            actionableCount === 0
              ? `Evaluated: ${sourceNote} passed with no coverage gaps identified.`
              : `Evaluated: ${actionableCount} test finding(s) affected this dimension (${sourceNote}).`,
        });
      } else if (evaluationCoverage.testSuiteState === 'tests_identified') {
        const execDetail =
          evaluationCoverage.testExecutionState === 'infrastructure_unavailable'
            ? 'test execution infrastructure was unavailable'
            : 'tests were identified in context/repo but did not execute';
        dimensionAssessments.push({
          dimension,
          status: 'partially_evaluated',
          score: null,
          rationale: `Partially evaluated: ${execDetail}.`,
        });
      } else if (
        evaluationCoverage.testSuiteState === 'no_test_suite_confirmed'
      ) {
        dimensionAssessments.push({
          dimension,
          status: 'not_evaluated',
          score: null,
          rationale:
            'Not evaluated: repository inspection confirmed no automated test suite exists.',
        });
      } else {
        const stateDetail =
          evaluationCoverage.testExecutionState === 'infrastructure_unavailable'
            ? 'test execution infrastructure was unavailable and no test suite was positively identified'
            : 'no test suite was positively identified in prepared context (does not prove absence in repository) and test execution did not run';
        dimensionAssessments.push({
          dimension,
          status: 'not_evaluated',
          score: null,
          rationale:
            actionableCount > 0
              ? `Not evaluated: ${stateDetail} (${actionableCount} coverage gap(s) flagged).`
              : `Not evaluated: ${stateDetail}.`,
        });
      }
      continue;
    }

    // change_risk
    if (!params.impactReport && !evaluationCoverage.diffPatternScan) {
      dimensionAssessments.push({
        dimension,
        status: 'not_evaluated',
        score: null,
        rationale: 'Not evaluated: no diff or impact analysis data available.',
      });
      continue;
    }

    let baseScore = 100;
    if (params.impactReport) {
      const { highImpactCount, affectedComponentsCount } =
        params.impactReport.summary;
      baseScore = Math.max(
        40,
        100 - highImpactCount * 8 - Math.max(0, affectedComponentsCount - 2) * 5,
      );
    }
    const riskScore = Math.max(0, Math.min(100, baseScore - totalDeduction));
    dimensionAssessments.push({
      dimension,
      status: params.impactReport ? 'evaluated' : 'partially_evaluated',
      score: riskScore,
      rationale: params.impactReport
        ? 'Evaluated from structural dependency distance and affected component scope.'
        : 'Partially evaluated from diff scope without impact graph.',
    });
  }

  let weightedSum = 0;
  let totalActiveWeight = 0;
  for (const assessment of dimensionAssessments) {
    if (assessment.score !== null) {
      const w = weights[assessment.dimension];
      weightedSum += assessment.score * w;
      totalActiveWeight += w;
    }
  }

  const rawScore =
    totalActiveWeight > 0 ? Math.round(weightedSum / totalActiveWeight) : 0;

  const evaluatedWeightRatio = Number(Math.min(1, totalActiveWeight).toFixed(2));
  const hasExecutionEvidence = Boolean(evaluationCoverage.executionVerification);
  const isCompositeMeaningful =
    evaluatedWeightRatio >= MINIMUM_SCORE_WEIGHT_THRESHOLD &&
    hasExecutionEvidence;

  // Numeric score is secondary and must not be published when rubric weight < threshold or execution evidence is absent
  const cappedByMissingExecution = !hasExecutionEvidence;
  const cappedScore = cappedByMissingExecution
    ? Math.min(rawScore, 59)
    : !evaluationCoverage.sufficientForApproval
      ? Math.min(rawScore, 74)
      : rawScore;
  const score: number | null = isCompositeMeaningful ? cappedScore : null;

  const blockers = normalizedFindings.filter(
    (f) =>
      f.classification === 'confirmed_finding' && f.severity === 'critical',
  );
  const blockerOverrideApplied = blockers.length > 0;
  // Recommendation gates always evaluate independently using rawScore when needed, never blocked by score === null
  const recommendation = classifyRecommendation(
    rawScore,
    normalizedFindings,
    blockerOverrideApplied,
    evaluationCoverage,
  );

  const evaluatedPct = Math.round(evaluatedWeightRatio * 100);
  const thresholdPct = Math.round(MINIMUM_SCORE_WEIGHT_THRESHOLD * 100);
  const unscoredReason = !isCompositeMeaningful
    ? !hasExecutionEvidence
      ? `Overall score withheld (Not scored): no execution checks ran and only ${evaluatedPct}% of weighted rubric dimensions (threshold ${thresholdPct}%) could be scored.`
      : `Overall score withheld (Not scored): evaluated rubric weight is ${evaluatedPct}% (below ${thresholdPct}% validity threshold).`
    : undefined;

  const scoreSummary: ScoreSummary = {
    scoreStatus: isCompositeMeaningful ? 'scored' : 'not_scored',
    score,
    isCompositeMeaningful,
    evaluatedWeightRatio,
    minimumWeightThreshold: MINIMUM_SCORE_WEIGHT_THRESHOLD,
    cappedByMissingExecution,
    ...(unscoredReason ? { unscoredReason } : {}),
    explanation: blockerOverrideApplied
      ? score !== null
        ? `Secondary score ${score}/100 is overridden by ${blockers.length} confirmed critical blocker(s) forcing request_changes.`
        : `Overall score not published (${evaluatedPct}% rubric evaluated); ${blockers.length} confirmed critical blocker(s) force request_changes.`
      : unscoredReason
        ? `${unscoredReason} Rely on primary recommendation, individual dimensions, and findings.`
        : !evaluationCoverage.sufficientForApproval
          ? `Secondary score ${score}/100 (capped at 74; ${evaluatedPct}% weighted rubric evaluated) without full test approval coverage.`
          : `Secondary score ${score}/100 reflects ${evaluatedPct}% evaluated rubric weight.`,
  };

  return {
    dimensionAssessments,
    score,
    scoreSummary,
    recommendation,
    blockerOverrideApplied,
    blockers,
    evaluationCoverage,
  };
}
