import { ContextQualityTier } from '../context-engine/context-engine.types';
import {
  ChangeSummary,
  DeterministicCheckInput,
  DimensionAssessment,
  EvaluationCoverage,
  ReviewFinding,
  ReviewRecommendation,
} from '../decision-engine/decision-engine.types';
import { ImpactAnalysisReport } from '../impact-analysis/impact-analysis.types';

export type ReviewRunStatus = 'completed' | 'partial' | 'failed';

export interface PartialFailureRecord {
  stage: 'impact_analysis' | 'ai_reasoning';
  code: string;
  message: string;
  occurredAt: string;
}

export interface PersistedPrReviewRecord {
  id: string;
  reviewJobId: string | null;
  prRevisionId: string;
  repositoryId: string;
  headCommitSha: string;
  status: ReviewRunStatus;
  contextSessionId: string | null;
  contextQuality: ContextQualityTier;
  score: number | null;
  recommendation: ReviewRecommendation;
  blockerOverrideApplied: boolean;
  changeSummary: ChangeSummary;
  impactReport: ImpactAnalysisReport | null;
  dimensionAssessments: DimensionAssessment[];
  findings: ReviewFinding[];
  blockers: ReviewFinding[];
  limitations: string[];
  partialFailures: PartialFailureRecord[];
  aiUsed: boolean;
  evaluationCoverage?: EvaluationCoverage;
  createdAt: Date;
  updatedAt: Date;
}

export interface ExecuteReviewOptions {
  deterministicChecks?: DeterministicCheckInput[];
  includeImpactAnalysis?: boolean;
  forceRecompute?: boolean;
}

export type FeedbackAction = 'accepted' | 'rejected' | 'corrected';

export interface ReviewFeedbackRecord {
  id: string;
  prRevisionId: string;
  repositoryId: string;
  findingId: string;
  action: FeedbackAction;
  comment: string;
  reviewer: string;
  createdAt: Date;
  updatedAt: Date;
}
