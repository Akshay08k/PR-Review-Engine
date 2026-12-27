export type ContextSessionStatus =
  | 'pending'
  | 'processing'
  | 'completed'
  | 'failed';

export type ContextQualityTier = 'rich' | 'limited' | 'minimal';

export type ContextSourceType =
  | 'pr_diff'
  | 'changed_file'
  | 'caller'
  | 'callee'
  | 'contract'
  | 'related_test'
  | 'pr_metadata'
  | 'history';

export type EvidenceProvenance = 'explicit' | 'inferred';

export type ContextReliability = 'high' | 'medium' | 'unverified_intent';

export interface ContextItem {
  id: string;
  sourceType: ContextSourceType;
  sourceId: string;
  filePath?: string;
  startLine?: number;
  endLine?: number;
  batchIndex?: number;
  explicitOrInferred: EvidenceProvenance;
  retrievalReason: string;
  commitSha: string;
  reliability: ContextReliability;
  priorityScore: number;
  estimatedTokens: number;
  content: string;
}

export interface BatchCheckpoint {
  batchIndex: number;
  filePaths: string[];
  completedAt: string;
  itemIds: string[];
  estimatedTokens: number;
}

export interface RolloverState {
  rolloverCount: number;
  summary: string;
  retainedEvidenceIds: string[];
  retainedFileReferences: string[];
  unresolvedBatchIndices: number[];
}

export interface ContextSessionError {
  code: string;
  message: string;
  userMessage: string;
  retryable: boolean;
  failedAt: string;
}

export interface PreparedContextBundle {
  sessionId: string;
  prRevisionId: string;
  repositoryId: string;
  headCommitSha: string;
  contextQuality: ContextQualityTier;
  limitations: string[];
  items: ContextItem[];
  checkpoints: BatchCheckpoint[];
  rollover?: RolloverState;
  stats: {
    totalTokens: number;
    tokenBudget: number;
    droppedItemsCount: number;
    batchCount: number;
    cacheHits: number;
    cacheMisses: number;
  };
}

export interface PrContextSessionRecord {
  id: string;
  prRevisionId: string;
  repositoryId: string;
  headCommitSha: string;
  status: ContextSessionStatus;
  contextQuality: ContextQualityTier;
  tokenBudget: number;
  tokensUsed: number;
  retryCount: number;
  maxRetries: number;
  lastError: ContextSessionError | null;
  intermediateCheckpoints: BatchCheckpoint[];
  contextBundle: PreparedContextBundle | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface ReusableCacheEntry<T = unknown> {
  id: string;
  repositoryId: string;
  filePath: string;
  contentHash: string;
  revisionSha: string;
  cacheKind: string;
  payload: T;
  createdAt: Date;
  lastAccessedAt: Date;
}

export interface ContextHistoryRecord {
  id: string;
  repositoryId: string;
  pullRequestId: string | null;
  commitSha: string;
  summary: string;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

export interface PrepareContextOptions {
  tokenBudget?: number;
  maxBatchFiles?: number;
  maxRetries?: number;
  retentionDays?: number;
  forceRecompute?: boolean;
}
