import { PreparedContextBundle } from '../context-engine/context-engine.types';
import { ImpactAnalysisReport } from '../impact-analysis/impact-analysis.types';
import {
  DimensionAssessment,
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

function classifyRecommendation(
  score: number,
  findings: ReviewFinding[],
  blockerOverrideApplied: boolean,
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
  if (score < 80) {
    return 'needs_review';
  }
  const hasActionableRemarks = findings.some(
    (f) => f.classification !== 'not_verifiable',
  );
  return hasActionableRemarks ? 'approve_with_comments' : 'approve';
}

/**
 * Evaluates category scores, aggregate score, and recommendation using a hybrid model
 * where unevaluated dimensions do not penalize the score and critical blockers override high scores.
 */
export function scoreDecisionEvaluation(params: {
  findings: ReviewFinding[];
  contextBundle: PreparedContextBundle;
  impactReport?: ImpactAnalysisReport;
  config?: ScoringConfig;
}): {
  dimensionAssessments: DimensionAssessment[];
  score: number;
  recommendation: ReviewRecommendation;
  blockerOverrideApplied: boolean;
  blockers: ReviewFinding[];
} {
  const weights = { ...DEFAULT_WEIGHTS, ...(params.config?.weights ?? {}) };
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
    }

    let baseScore = 100;
    if (dimension === 'change_risk' && params.impactReport) {
      const { highImpactCount, affectedComponentsCount } =
        params.impactReport.summary;
      baseScore = Math.max(
        40,
        100 - highImpactCount * 8 - Math.max(0, affectedComponentsCount - 2) * 5,
      );
    }

    const totalDeduction = dimFindings.reduce(
      (sum, f) => sum + deductionForFinding(f),
      0,
    );
    const finalScore = Math.max(0, Math.min(100, baseScore - totalDeduction));

    const actionableCount = dimFindings.filter(
      (f) => f.classification !== ('not_verifiable' as FindingClassification),
    ).length;

    dimensionAssessments.push({
      dimension,
      status: 'evaluated',
      score: finalScore,
      rationale:
        actionableCount === 0
          ? 'No defects or concerns identified from available evidence.'
          : `${actionableCount} finding(s) or concern(s) affected this dimension.`,
    });
  }

  let weightedSum = 0;
  let totalActiveWeight = 0;
  for (const assessment of dimensionAssessments) {
    if (assessment.status === 'evaluated' && assessment.score !== null) {
      const w = weights[assessment.dimension];
      weightedSum += assessment.score * w;
      totalActiveWeight += w;
    }
  }

  const score =
    totalActiveWeight > 0 ? Math.round(weightedSum / totalActiveWeight) : 100;

  const blockers = params.findings.filter(
    (f) =>
      f.classification === 'confirmed_finding' && f.severity === 'critical',
  );
  const blockerOverrideApplied = blockers.length > 0;
  const recommendation = classifyRecommendation(
    score,
    params.findings,
    blockerOverrideApplied,
  );

  return {
    dimensionAssessments,
    score,
    recommendation,
    blockerOverrideApplied,
    blockers,
  };
}
