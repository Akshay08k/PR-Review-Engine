export type ImpactLevel = 'high' | 'medium' | 'low';

export type ImpactReasonType =
  | 'direct_caller'
  | 'transitive_caller'
  | 'direct_dependent'
  | 'transitive_dependent'
  | 'affected_test';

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
  impactLevel: ImpactLevel;
  distance: number;
  isTestFile: boolean;
  reasons: ImpactReasonType[];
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

export interface AnalyzeChangesInput {
  repositoryId: string;
  commitSha: string;
  changedFilePaths: string[];
  changedSymbolNames?: string[];
  maxDepth?: number;
  maxImpactedFiles?: number;
}
