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

export type ReasoningFocusArea =
  | 'logic_edge_cases'
  | 'security_authorization'
  | 'data_integrity'
  | 'caller_contract_compatibility'
  | 'test_confidence';

export type EvidenceVerificationStatus =
  | 'verified'
  | 'downgraded'
  | 'unverified';

export interface EvidenceVerificationDetail {
  status: EvidenceVerificationStatus;
  fileExists: boolean;
  lineRangeValid: boolean;
  snippetMatched: boolean;
  symbolVerified: boolean | 'not_applicable';
  notes: string[];
}

export interface FindingEvidence {
  sourceType: string;
  filePath?: string;
  startLine?: number;
  endLine?: number;
  snippet?: string;
  symbolName?: string;
  checkName?: string;
  explanation: string;
}

export interface ReviewFinding {
  id: string;
  dimension: EvaluationDimension;
  classification: FindingClassification;
  severity: FindingSeverity;
  confidence: FindingConfidence;
  focusArea?: ReasoningFocusArea;
  title: string;
  description: string;
  whyItMatters: string;
  suggestedFix?: string;
  verificationQuestion?: string;
  hypothesisIds?: string[];
  evidence: FindingEvidence[];
  evidenceVerification?: EvidenceVerificationDetail;
  origin: 'deterministic' | 'ai_reasoned';
}

export interface DeterministicCheckInput {
  name: string;
  category: 'build' | 'typecheck' | 'lint' | 'test' | 'static_analysis';
  passed: boolean;
  summary: string;
  filePath?: string;
  line?: number;
  source?: 'local_runner' | 'trusted_ci';
  executionStatus?: 'executed' | 'not_executed' | 'infrastructure_unavailable';
}

export type TestSuiteDetectionState =
  | 'tests_identified'
  | 'no_test_suite_positively_identified'
  | 'no_test_suite_confirmed';

export type TestExecutionState =
  | 'passed'
  | 'failed'
  | 'not_executed'
  | 'not_attempted'
  | 'infrastructure_unavailable'
  | 'trusted_ci_passed'
  | 'trusted_ci_failed';

export type OverallScoreStatus = 'scored' | 'not_scored';

export interface ScoreSummary {
  scoreStatus: OverallScoreStatus;
  score: number | null;
  isCompositeMeaningful: boolean;
  evaluatedWeightRatio: number;
  minimumWeightThreshold: number;
  cappedByMissingExecution: boolean;
  unscoredReason?: string;
  explanation: string;
}

export type DimensionStatus =
  | 'evaluated'
  | 'partially_evaluated'
  | 'not_evaluated';

export interface DimensionAssessment {
  dimension: EvaluationDimension;
  status: DimensionStatus;
  score: number | null;
  rationale: string;
}

export interface EvidenceCategoryCoverage {
  static: boolean;
  execution: boolean;
  reasoning: boolean;
}

export interface EvaluationCoverage {
  build: boolean;
  typecheck: boolean;
  lint: boolean;
  test: boolean;
  staticAnalysis: boolean;
  aiReasoning: boolean;
  aiChangeSummary?: boolean;
  aiBehavioralReasoning?: boolean;
  aiEvidenceVerification?: boolean;
  deterministicAnalysis?: boolean;
  executionVerification?: boolean;
  evidenceCategories?: EvidenceCategoryCoverage;
  testSuiteState?: TestSuiteDetectionState;
  testExecutionState?: TestExecutionState;
  trustedCiEvidence?: boolean;
  diffPatternScan: boolean;
  impactGraphAnalysis: boolean;
  sufficientForApproval: boolean;
  missingVerificationAreas: string[];
}

export interface DecisionPartialFailure {
  stage: 'impact_analysis' | 'ai_reasoning';
  code: string;
  message: string;
  occurredAt: string;
}

export type IntentAlignmentStatus =
  | 'aligned'
  | 'partially_aligned'
  | 'unclear'
  | 'diverges';

export interface ModifiedContractSummary {
  area: string;
  name: string;
  changeSummary: string;
  filePaths: string[];
}

export interface ImportantImplementationChange {
  title: string;
  filePath: string;
  summary: string;
}

export type RiskHypothesisResolutionState =
  | 'confirmed'
  | 'rejected_with_evidence'
  | 'uncertain'
  | 'not_evaluated';

export interface RiskHypothesisEvidenceRef {
  filePath: string;
  startLine?: number;
  symbolName?: string;
  snippet?: string;
  explanation: string;
}

export interface RiskHypothesisResolution {
  hypothesisId: string;
  hypothesis: string;
  state: RiskHypothesisResolutionState;
  confidence: FindingConfidence;
  changedSymbols: string[];
  impactedSymbols: string[];
  impactedFiles: string[];
  evidenceReferences: RiskHypothesisEvidenceRef[];
  resultingFindingIds: string[];
  verificationQuestions: string[];
  rationale: string;
}

export interface AiChangeUnderstanding {
  source: 'ai';
  technicalSummary: string;
  inferredIntent: string;
  intentAlignment: IntentAlignmentStatus;
  intentAlignmentRationale: string;
  modifiedContracts: ModifiedContractSummary[];
  importantChanges: ImportantImplementationChange[];
  riskHypotheses: string[];
  knowledgeGaps: string[];
}

export interface EvidenceCalibrationRejectedCandidate {
  title: string;
  filePath?: string;
  reason: string;
}

export interface EvidenceCalibrationMetrics {
  totalAiCandidates: number;
  verifiedCount: number;
  downgradedCount: number;
  rejectedCount: number;
  promotedCriticalCount: number;
  rejectedCandidates: EvidenceCalibrationRejectedCandidate[];
}

export interface ChangeSummary {
  changedFilesCount: number;
  changedFiles: string[];
  contextQuality: ContextQualityTier;
  affectedComponents: string[];
  impactedFilesCount: number;
  impactedTestsCount: number;
  prIntent?: string;
  evaluationCoverage?: EvaluationCoverage;
  aiUnderstanding?: AiChangeUnderstanding;
  riskHypothesisResolutions?: RiskHypothesisResolution[];
  evidenceCalibration?: EvidenceCalibrationMetrics;
  scoreSummary?: ScoreSummary;
}

export interface DecisionEvaluationInput {
  contextBundle: PreparedContextBundle;
  impactReport?: ImpactAnalysisReport;
  deterministicChecks?: DeterministicCheckInput[];
  baseCommitSha?: string;
  repositoryHasTests?: boolean;
  repositoryTestSuiteConfirmedAbsent?: boolean;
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
  score: number | null;
  scoreSummary?: ScoreSummary;
  recommendation: ReviewRecommendation;
  blockerOverrideApplied: boolean;
  blockers: ReviewFinding[];
  limitations: string[];
  partialFailures: DecisionPartialFailure[];
  contextQuality: ContextQualityTier;
  aiUsed: boolean;
  evaluationCoverage: EvaluationCoverage;
  evidenceCalibration?: EvidenceCalibrationMetrics;
  riskHypothesisResolutions?: RiskHypothesisResolution[];
  evaluatedAt: string;
}
