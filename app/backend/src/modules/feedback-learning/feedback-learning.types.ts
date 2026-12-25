import { FeedbackAction } from '../review-workflow/review-workflow.types';

export type CalibrationAction = 'suppress' | 'downgrade_severity';

export interface EnrichedReviewFeedbackRecord {
  id: string;
  prRevisionId: string;
  repositoryId: string;
  findingId: string;
  ruleKey: string | null;
  dimension: string | null;
  severity: string | null;
  classification: string | null;
  action: FeedbackAction;
  comment: string;
  reviewer: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CalibrationRuleRecord {
  id: string;
  repositoryId: string;
  ruleKey: string;
  action: CalibrationAction;
  reason: string;
  sourceMetrics: Record<string, unknown>;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface FeedbackRuleStats {
  ruleKey: string;
  dimension: string | null;
  totalCount: number;
  acceptedCount: number;
  rejectedCount: number;
  correctedCount: number;
  rejectionRate: number;
  latestComments: string[];
}

export interface CalibrationRecommendation {
  ruleKey: string;
  recommendedAction: CalibrationAction;
  rejectionRate: number;
  sampleCount: number;
  rationale: string;
}

export interface RepositoryFeedbackReport {
  repositoryId: string;
  totalReviews: number;
  totalFeedback: number;
  acceptanceRate: number;
  rejectionRate: number;
  byRule: FeedbackRuleStats[];
  noisyRules: CalibrationRecommendation[];
  activeCalibrations: CalibrationRuleRecord[];
}
