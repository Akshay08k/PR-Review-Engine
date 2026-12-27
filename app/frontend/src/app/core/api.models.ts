export interface RepositoryRecord {
  id: string;
  name: string;
  rootPath: string;
  defaultBranch: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RepositoryRevisionRecord {
  id: string;
  repositoryId: string;
  commitSha: string;
  branchName: string | null;
  commitMessage: string | null;
  committedAt: string | null;
  scannedAt: string;
  indexedAt?: string | null;
  fileCount: number;
}

export interface PullRequestRecord {
  id: string;
  repositoryId: string;
  provider: 'github' | 'local';
  externalPrNumber: number;
  title: string;
  description: string;
  author: string;
  sourceBranch: string;
  targetBranch: string;
  status: 'open' | 'closed' | 'merged';
  latestHeadSha: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PrRevisionRecord {
  id: string;
  pullRequestId: string;
  baseCommitSha: string;
  headCommitSha: string;
  lifecycleState: 'active' | 'superseded' | 'closed';
  changedFileCount: number;
  createdAt: string;
}

export interface PullRequestWithLatestRevision {
  pullRequest: PullRequestRecord;
  latestRevision: PrRevisionRecord | null;
}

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
  confidence: 'high' | 'medium' | 'low';
  focusArea?: ReasoningFocusArea;
  title: string;
  description: string;
  whyItMatters: string;
  suggestedFix?: string;
  verificationQuestion?: string;
  evidence: FindingEvidence[];
  evidenceVerification?: EvidenceVerificationDetail;
  origin: 'deterministic' | 'ai_reasoned';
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

export interface ImpactEvidence {
  sourceFilePath: string;
  targetFilePath: string;
  line: number;
  relationship: 'symbol_call' | 'semantic_reference' | 'import' | 'test_match';
  symbolOrSource: string;
  explanation: string;
}

export interface ImpactedItem {
  filePath: string;
  component: string;
  impactScore: number;
  impactLevel: 'high' | 'medium' | 'low';
  distance: number;
  isTestFile: boolean;
  reasons: string[];
  evidence: ImpactEvidence[];
  explanation: string;
}

export interface ImpactAnalysisReport {
  prRevisionId?: string;
  repositoryId: string;
  headCommitSha: string;
  maxDepth: number;
  changedFiles: string[];
  changedSymbols: string[];
  impactedItems: ImpactedItem[];
  impactedTests: ImpactedItem[];
  affectedComponents: string[];
  summary: {
    changedFilesCount: number;
    impactedFilesCount: number;
    impactedTestsCount: number;
    affectedComponentsCount: number;
    highImpactCount: number;
    mediumImpactCount: number;
    lowImpactCount: number;
  };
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
  confidence: 'high' | 'medium' | 'low';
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
  contextQuality: 'rich' | 'limited' | 'minimal';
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
  status: 'completed' | 'partial' | 'failed';
  contextSessionId: string | null;
  contextQuality: 'rich' | 'limited' | 'minimal';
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
  evidenceCalibration?: EvidenceCalibrationMetrics;
  createdAt: string;
  updatedAt: string;
}

export type FeedbackAction = 'accepted' | 'rejected' | 'corrected';

export type ReviewJobStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface ReviewJobError {
  code: string;
  message: string;
  userMessage: string;
  retryable: boolean;
  failedAt: string;
}

export interface ReviewJobRecord {
  id: string;
  prRevisionId: string;
  repositoryId: string;
  headCommitSha: string;
  status: ReviewJobStatus;
  attempts: number;
  maxAttempts: number;
  availableAt: string;
  lockedAt: string | null;
  lockedBy: string | null;
  payload: Record<string, unknown>;
  lastError: ReviewJobError | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface ReviewFeedbackRecord {
  id: string;
  prRevisionId: string;
  repositoryId: string;
  findingId: string;
  action: FeedbackAction;
  comment: string;
  reviewer: string;
  createdAt: string;
  updatedAt: string;
}
