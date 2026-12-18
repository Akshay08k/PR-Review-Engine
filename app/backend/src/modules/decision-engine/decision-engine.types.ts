import {
  ContextQualityTier,
  PreparedContextBundle,
} from '../context-engine/context-engine.types';
import { ImpactAnalysisReport } from '../impact-analysis/impact-analysis.types';

export type EvaluationDimension =
  | 'technical_correctness'
  | 'logic_behavior'
  | 'code_quality'
  | 'test_confidence'
  | 'business_compliance'
  | 'change_risk';

export type FindingClassification =
  | 'confirmed_finding'
  | 'potential_concern'
  | 'not_verifiable';

export type FindingSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export type FindingConfidence = 'high' | 'medium' | 'low';

export type ReviewRecommendation =
  | 'approve'
  | 'approve_with_comments'
  | 'needs_review'
  | 'request_changes';

export interface FindingEvidence {
  sourceType: string;
  filePath?: string;
  startLine?: number;
  endLine?: number;
  snippet?: string;
  checkName?: string;
  explanation: string;
}

export interface ReviewFinding {
  id: string;
  dimension: EvaluationDimension;
  classification: FindingClassification;
  severity: FindingSeverity;
  confidence: FindingConfidence;
  title: string;
  description: string;
  whyItMatters: string;
  evidence: FindingEvidence[];
  origin: 'deterministic' | 'ai_reasoned';
}

export interface DeterministicCheckInput {
  name: string;
  category: 'build' | 'typecheck' | 'lint' | 'test' | 'static_analysis';
  passed: boolean;
  summary: string;
  filePath?: string;
  line?: number;
}

export interface DimensionAssessment {
  dimension: EvaluationDimension;
  status: 'evaluated' | 'not_evaluated';
  score: number | null;
  rationale: string;
}

export interface ChangeSummary {
  changedFilesCount: number;
  changedFiles: string[];
  contextQuality: ContextQualityTier;
  affectedComponents: string[];
  impactedFilesCount: number;
  impactedTestsCount: number;
  prIntent?: string;
}

export interface DecisionEvaluationInput {
  contextBundle: PreparedContextBundle;
  impactReport?: ImpactAnalysisReport;
  deterministicChecks?: DeterministicCheckInput[];
}

export interface ScoringConfig {
  weights?: Partial<Record<EvaluationDimension, number>>;
}

export interface PrDecisionReport {
  prRevisionId: string;
  repositoryId: string;
  headCommitSha: string;
  changeSummary: ChangeSummary;
  findings: ReviewFinding[];
  dimensionAssessments: DimensionAssessment[];
  score: number;
  recommendation: ReviewRecommendation;
  blockerOverrideApplied: boolean;
  blockers: ReviewFinding[];
  limitations: string[];
  contextQuality: ContextQualityTier;
  aiUsed: boolean;
  evaluatedAt: string;
}
