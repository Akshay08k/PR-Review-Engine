import { Injectable } from '@nestjs/common';
import { FileAnalysisResult, SupportedLanguage } from './code-understanding.types';
import { detectLanguage } from './language-detector';
import { RoslynAnalyzer } from './roslyn.analyzer';
import { TreeSitterAnalyzer } from './tree-sitter.analyzer';

@Injectable()
export class CodeUnderstandingService {
  constructor(
    private readonly treeSitter: TreeSitterAnalyzer,
    private readonly roslyn: RoslynAnalyzer,
  ) {}

  detectLanguage(filePath: string, content?: string): SupportedLanguage {
    return detectLanguage(filePath, content);
  }

  /**
   * Analyzes a single source file using Roslyn (for C# when available) or Tree-sitter.
   */
  async analyzeFile(
    filePath: string,
    content: string,
  ): Promise<FileAnalysisResult> {
    const language = detectLanguage(filePath, content);

    if (language === 'csharp' && (await this.roslyn.isAvailable())) {
      return this.roslyn.analyzeFile({ filePath, content, language });
    }

    return this.treeSitter.analyzeFile({ filePath, content, language });
  }

  /**
   * Analyzes a batch of repository files, routing C# files through Roslyn together
   * for cross-file semantic resolution when available, and all other supported
   * languages through Tree-sitter.
   */
  async analyzeProjectFiles(
    rootPath: string,
    filePaths: string[],
    readFileContent: (filePath: string) => Promise<string>,
  ): Promise<FileAnalysisResult[]> {
    const csharpFiles: string[] = [];
    const otherFiles: Array<{ filePath: string; language: SupportedLanguage }> = [];

    for (const filePath of filePaths) {
      const language = detectLanguage(filePath);
      if (language === 'csharp') {
        csharpFiles.push(filePath);
      } else {
        otherFiles.push({ filePath, language });
      }
    }

    const results: FileAnalysisResult[] = [];

    if (csharpFiles.length > 0) {
      if (await this.roslyn.isAvailable()) {
        const roslynResults = await this.roslyn.analyzeProject(
          rootPath,
          csharpFiles,
        );
        results.push(...roslynResults);
      } else {
        for (const filePath of csharpFiles) {
          const content = await readFileContent(filePath);
          results.push(
            await this.treeSitter.analyzeFile({
              filePath,
              content,
              language: 'csharp',
            }),
          );
        }
      }
    }

    for (const item of otherFiles) {
      const content = await readFileContent(item.filePath);
      const language =
        item.language === 'unknown'
          ? detectLanguage(item.filePath, content)
          : item.language;
      results.push(
        await this.treeSitter.analyzeFile({
          filePath: item.filePath,
          content,
          language,
        }),
      );
    }

    return results;
  }
}
