import { DiffChangeType, DiffHunk } from '../../infrastructure/git/diff-parser';
import { SymbolKind } from '../repository-intelligence/code-understanding/code-understanding.types';

export type GitProviderName = 'github' | 'local';

export type PrStatus = 'open' | 'closed' | 'merged';

export type PrRevisionLifecycleState = 'active' | 'superseded' | 'closed';

export type PrWebhookAction =
  | 'opened'
  | 'synchronize'
  | 'reopened'
  | 'edited'
  | 'closed'
  | 'merged';

export interface NormalizedPrEvent {
  provider: GitProviderName;
  action: PrWebhookAction;
  repositoryName: string;
  repositoryFullName: string;
  externalPrNumber: number;
  title: string;
  description: string;
  author: string;
  sourceBranch: string;
  targetBranch: string;
  baseCommitSha: string;
  headCommitSha: string;
}

export interface GitProviderAdapter {
  readonly providerName: GitProviderName;
  verifyWebhookSignature(
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>,
    secret: string,
  ): boolean;
  parsePullRequestWebhook(
    headers: Record<string, string | string[] | undefined>,
    payload: unknown,
  ): NormalizedPrEvent | null;
}

export interface ChangedSymbolRef {
  symbolId?: string;
  name: string;
  kind: SymbolKind;
  containerName?: string | null;
  startLine: number;
  endLine: number;
}

export interface PullRequestRecord {
  id: string;
  repositoryId: string;
  provider: GitProviderName;
  externalPrNumber: number;
  title: string;
  description: string;
  author: string;
  sourceBranch: string;
  targetBranch: string;
  status: PrStatus;
  latestHeadSha: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PrRevisionRecord {
  id: string;
  pullRequestId: string;
  baseCommitSha: string;
  headCommitSha: string;
  lifecycleState: PrRevisionLifecycleState;
  changedFileCount: number;
  createdAt: Date;
}

export interface PrChangedFileRecord {
  id: string;
  prRevisionId: string;
  filePath: string;
  previousPath: string | null;
  changeType: DiffChangeType;
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
  changedSymbols: ChangedSymbolRef[];
}

export interface IngestPullRequestInput {
  repositoryId: string;
  provider?: GitProviderName;
  externalPrNumber: number;
  title: string;
  description?: string;
  author: string;
  sourceBranch: string;
  targetBranch: string;
  baseRef: string;
  headRef: string;
  status?: PrStatus;
}

export interface IngestPullRequestResult {
  pullRequest: PullRequestRecord;
  revision: PrRevisionRecord;
  supersededRevisionCount: number;
  changedFiles: PrChangedFileRecord[];
}
