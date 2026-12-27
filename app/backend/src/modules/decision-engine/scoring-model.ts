import { PreparedContextBundle } from '../context-engine/context-engine.types';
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
  ScoringConfig,
} from './decision-engine.types';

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
  aiUsed: boolean;
}): EvaluationCoverage {
  const checks = params.deterministicChecks ?? [];
  const build = checks.some((c) => c.category === 'build');
  const typecheck = checks.some((c) => c.category === 'typecheck');
  const lint = checks.some((c) => c.category === 'lint');
  const test = checks.some((c) => c.category === 'test');
  const staticAnalysis = checks.some((c) => c.category === 'static_analysis');
  const aiReasoning = Boolean(params.aiUsed);
  const diffPatternScan = params.contextBundle.items.some(
    (i) => i.sourceType === 'pr_diff',
  );
  const impactGraphAnalysis = Boolean(params.impactReport);

  const missingVerificationAreas: string[] = [];
  if (!build && !typecheck) {
    missingVerificationAreas.push('build/typecheck execution');
  }
  if (!test) {
    missingVerificationAreas.push('automated test execution');
  }
  if (!lint && !staticAnalysis) {
    missingVerificationAreas.push('lint/static-analysis execution');
  }
  if (!aiReasoning) {
    missingVerificationAreas.push('AI semantic reasoning');
  }

  const sufficientForApproval =
    (aiReasoning && (test || build || typecheck)) ||
    (test && (build || typecheck || staticAnalysis));

  return {
    build,
    typecheck,
    lint,
    test,
    staticAnalysis,
    aiReasoning,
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
  if (hasHighConfirmed || score < 60) {
    return 'request_changes';
  }

  const hasCriticalConcern = findings.some(
    (f) =>
      f.classification === 'potential_concern' && f.severity === 'critical',
  );
  if (hasCriticalConcern || !evaluationCoverage.sufficientForApproval) {
    return 'needs_review';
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
  hasSubstantiveCheck: boolean;
  hasFullCheck: boolean;
  hasDiffPatternScan: boolean;
  fullLabel: string;
  partialLabel: string;
  patternOnlyLabel: string;
}): { status: DimensionStatus; score: number | null; rationale: string } {
  if (!params.hasSubstantiveCheck) {
    if (!params.hasDiffPatternScan) {
      return {
        status: 'not_evaluated',
        score: null,
        rationale: `Not evaluated: ${params.patternOnlyLabel}`,
      };
    }
    if (params.actionableCount === 0) {
      return {
        status: 'partially_evaluated',
        score: null,
        rationale: `Partially evaluated (${params.patternOnlyLabel}). No defects detected by regex scan, but substantive verification did not run.`,
      };
    }
    return {
      status: 'partially_evaluated',
      score: Math.max(0, Math.min(100, 100 - params.totalDeduction)),
      rationale: `${params.actionableCount} pattern concern(s) found (${params.patternOnlyLabel}); substantive checks did not run.`,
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
 * that tracks verification coverage honestly, avoids 100/100 evaluated scores when
 * substantive checks did not run, routes unverified PRs to needs_review, and overrides
 * high scores on confirmed critical blockers.
 */
export function scoreDecisionEvaluation(params: {
  findings: ReviewFinding[];
  contextBundle: PreparedContextBundle;
  impactReport?: ImpactAnalysisReport;
  deterministicChecks?: DeterministicCheckInput[];
  aiUsed?: boolean;
  config?: ScoringConfig;
}): {
  dimensionAssessments: DimensionAssessment[];
  score: number;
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
    aiUsed: params.aiUsed ?? false,
  });

  const allDimensions: EvaluationDimension[] = [
    'technical_correctness',
    'logic_behavior',
    'code_quality',
    'test_confidence',
    'business_compliance',
    'change_risk',
  ];

  const dimensionAssessments: DimensionAssessment[] = [];

  for (const dimension of allDimensions) {
    const dimFindings = params.findings.filter((f) => f.dimension === dimension);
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
            'Not evaluated: no linked business requirement or acceptance criteria available.',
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
        hasSubstantiveCheck:
          evaluationCoverage.build ||
          evaluationCoverage.typecheck ||
          evaluationCoverage.staticAnalysis ||
          evaluationCoverage.aiReasoning,
        hasFullCheck:
          (evaluationCoverage.build || evaluationCoverage.typecheck) &&
          (evaluationCoverage.staticAnalysis ||
            evaluationCoverage.aiReasoning ||
            (evaluationCoverage.build && evaluationCoverage.typecheck)),
        hasDiffPatternScan: evaluationCoverage.diffPatternScan,
        fullLabel: 'Evaluated',
        partialLabel: 'Partially evaluated',
        patternOnlyLabel:
          'diff secret/eval scan only — no build, typecheck, static analysis, or AI reasoning ran',
      });
      dimensionAssessments.push({ dimension, ...evaluated });
      continue;
    }

    if (dimension === 'logic_behavior') {
      const evaluated = evaluateStandardDimension({
        actionableCount,
        totalDeduction,
        hasSubstantiveCheck:
          evaluationCoverage.aiReasoning || evaluationCoverage.staticAnalysis,
        hasFullCheck: evaluationCoverage.aiReasoning,
        hasDiffPatternScan: evaluationCoverage.diffPatternScan,
        fullLabel: 'Evaluated',
        partialLabel: 'Partially evaluated',
        patternOnlyLabel:
          'diff empty-catch scan only — no AI behavioral reasoning or semantic analysis ran',
      });
      dimensionAssessments.push({ dimension, ...evaluated });
      continue;
    }

    if (dimension === 'code_quality') {
      const evaluated = evaluateStandardDimension({
        actionableCount,
        totalDeduction,
        hasSubstantiveCheck:
          evaluationCoverage.lint ||
          evaluationCoverage.staticAnalysis ||
          evaluationCoverage.aiReasoning,
        hasFullCheck:
          (evaluationCoverage.lint || evaluationCoverage.staticAnalysis) &&
          evaluationCoverage.aiReasoning,
        hasDiffPatternScan: evaluationCoverage.diffPatternScan,
        fullLabel: 'Evaluated',
        partialLabel: 'Partially evaluated',
        patternOnlyLabel:
          'diff log/TODO scan only — no linter, static analysis, or AI quality review ran',
      });
      dimensionAssessments.push({ dimension, ...evaluated });
      continue;
    }

    if (dimension === 'test_confidence') {
      if (evaluationCoverage.test) {
        const finalScore = Math.max(0, Math.min(100, 100 - totalDeduction));
        dimensionAssessments.push({
          dimension,
          status: 'evaluated',
          score: finalScore,
          rationale:
            actionableCount === 0
              ? 'Evaluated: automated test check passed with no coverage gaps identified.'
              : `Evaluated: ${actionableCount} test finding(s) affected this dimension.`,
        });
      } else {
        dimensionAssessments.push({
          dimension,
          status: 'partially_evaluated',
          score:
            actionableCount > 0
              ? Math.max(0, Math.min(100, 100 - totalDeduction))
              : null,
          rationale:
            actionableCount > 0
              ? `Partially evaluated (automated tests did not execute): ${actionableCount} coverage gap(s) identified.`
              : 'Partially evaluated: matching test files exist in context, but automated tests were not executed.',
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

  const score =
    totalActiveWeight > 0 ? Math.round(weightedSum / totalActiveWeight) : 0;

  const blockers = params.findings.filter(
    (f) =>
      f.classification === 'confirmed_finding' && f.severity === 'critical',
  );
  const blockerOverrideApplied = blockers.length > 0;
  const recommendation = classifyRecommendation(
    score,
    params.findings,
    blockerOverrideApplied,
    evaluationCoverage,
  );

  return {
    dimensionAssessments,
    score,
    recommendation,
    blockerOverrideApplied,
    blockers,
    evaluationCoverage,
  };
}
