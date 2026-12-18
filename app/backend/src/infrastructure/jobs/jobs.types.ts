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
  availableAt: Date;
  lockedAt: Date | null;
  lockedBy: string | null;
  payload: Record<string, unknown>;
  lastError: ReviewJobError | null;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
}
