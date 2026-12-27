export interface RepositoryRecord {
  id: string;
  tenantId: string;
  name: string;
  rootPath: string;
  defaultBranch: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RepositoryRevisionRecord {
  id: string;
  repositoryId: string;
  commitSha: string;
  branchName: string | null;
  commitMessage: string | null;
  committedAt: Date | null;
  scannedAt: Date;
  indexedAt?: Date | null;
  fileCount: number;
}

export interface RepositoryFileRecord {
  id: string;
  revisionId: string;
  repositoryId: string;
  filePath: string;
  extension: string;
  sizeBytes: number;
  contentHash: string;
  status: string;
}

export interface ScannedFileMetadata {
  filePath: string;
  extension: string;
  sizeBytes: number;
  contentHash: string;
  status: 'tracked';
}

export interface RegisterRepositoryInput {
  tenantId?: string;
  name: string;
  rootPath: string;
  defaultBranch?: string | null;
}

export interface ScanRepositoryResult {
  repository: RepositoryRecord;
  revision: RepositoryRevisionRecord;
  alreadyScanned: boolean;
  files: RepositoryFileRecord[];
}
