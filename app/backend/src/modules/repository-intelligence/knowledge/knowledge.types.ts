import {
  ReferenceKind,
  SupportedLanguage,
  SymbolKind,
} from '../code-understanding/code-understanding.types';

export interface IndexedSymbolRecord {
  id: string;
  repositoryId: string;
  revisionId: string;
  fileId: string;
  filePath: string;
  name: string;
  kind: SymbolKind;
  containerName: string | null;
  startLine: number;
  endLine: number;
  analyzer: string;
}

export interface IndexedImportRecord {
  id: string;
  repositoryId: string;
  revisionId: string;
  sourceFileId: string;
  sourceFilePath: string;
  importSource: string;
  specifiers: string[];
  line: number;
}

export interface IndexedReferenceRecord {
  id: string;
  repositoryId: string;
  revisionId: string;
  sourceFileId: string;
  sourceFilePath: string;
  symbolName: string;
  kind: ReferenceKind;
  line: number;
  targetFilePath: string | null;
  targetSymbol: string | null;
}

export interface IndexRevisionResult {
  repositoryId: string;
  revisionId: string;
  commitSha: string;
  alreadyIndexed: boolean;
  totalFiles: number;
  reusedFilesCount: number;
  parsedFilesCount: number;
  symbolCount: number;
  importCount: number;
  referenceCount: number;
}

export interface RevisionFreshnessStatus {
  repositoryId: string;
  commitSha: string;
  scanned: boolean;
  indexed: boolean;
  indexedAt: Date | null;
  fileCount: number;
}

export interface TextSearchMatch {
  filePath: string;
  line: number;
  column: number;
  lineText: string;
}

export interface TraversalEdge {
  fromFilePath: string;
  toFilePath: string;
  reason: 'import' | 'reference';
  symbolOrSource: string;
  line: number;
}

export interface TraversalResult {
  startFilePath: string;
  maxDepth: number;
  visitedFiles: Array<{ filePath: string; depth: number; language?: SupportedLanguage }>;
  edges: TraversalEdge[];
}
