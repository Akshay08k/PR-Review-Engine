export type SupportedLanguage =
  | 'typescript'
  | 'tsx'
  | 'javascript'
  | 'csharp'
  | 'python'
  | 'go'
  | 'rust'
  | 'java'
  | 'unknown';

export type SymbolKind =
  | 'class'
  | 'interface'
  | 'function'
  | 'method'
  | 'type'
  | 'enum'
  | 'property'
  | 'namespace'
  | 'variable';

export type ReferenceKind =
  | 'call'
  | 'type'
  | 'identifier'
  | 'member_access';

export interface ExtractedSymbol {
  name: string;
  kind: SymbolKind;
  filePath: string;
  startLine: number;
  endLine: number;
  containerName?: string;
}

export interface ExtractedImport {
  source: string;
  specifiers: string[];
  filePath: string;
  line: number;
}

export interface ExtractedReference {
  symbolName: string;
  kind: ReferenceKind;
  filePath: string;
  line: number;
  targetFilePath?: string;
  targetSymbol?: string;
}

export interface FileAnalysisInput {
  filePath: string;
  content: string;
  language: SupportedLanguage;
}

export interface FileAnalysisResult {
  filePath: string;
  language: SupportedLanguage;
  analyzer: 'tree-sitter' | 'roslyn' | 'none';
  symbols: ExtractedSymbol[];
  imports: ExtractedImport[];
  references: ExtractedReference[];
}

export interface LanguageAnalyzer {
  readonly name: 'tree-sitter' | 'roslyn';
  supports(language: SupportedLanguage): boolean;
  analyzeFile(input: FileAnalysisInput): Promise<FileAnalysisResult>;
  analyzeProject?(
    rootPath: string,
    filePaths: string[],
  ): Promise<FileAnalysisResult[]>;
}
