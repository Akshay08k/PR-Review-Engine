import { Injectable } from '@nestjs/common';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import {
  FileAnalysisInput,
  FileAnalysisResult,
  LanguageAnalyzer,
  SupportedLanguage,
} from './code-understanding.types';

const execFileAsync = promisify(execFile);
const MAX_BUFFER_BYTES = 20 * 1024 * 1024;

@Injectable()
export class RoslynAnalyzer implements LanguageAnalyzer {
  readonly name = 'roslyn' as const;
  private readonly dllPath: string;
  private readonly csprojPath: string;
  private availabilityPromise: Promise<boolean> | null = null;

  constructor() {
    const toolsDir = path.resolve(
      __dirname,
      '..',
      '..',
      '..',
      '..',
      'tools',
      'roslyn-analyzer',
    );
    this.dllPath = path.join(
      toolsDir,
      'bin',
      'Release',
      'net8.0',
      'RoslynAnalyzer.dll',
    );
    this.csprojPath = path.join(toolsDir, 'RoslynAnalyzer.csproj');
  }

  supports(language: SupportedLanguage): boolean {
    return language === 'csharp';
  }

  async isAvailable(): Promise<boolean> {
    if (!this.availabilityPromise) {
      this.availabilityPromise = this.checkAvailability();
    }
    return this.availabilityPromise;
  }

  private async checkAvailability(): Promise<boolean> {
    try {
      await execFileAsync('dotnet', ['--version']);
      await fs.access(this.dllPath);
      return true;
    } catch {
      return false;
    }
  }

  async analyzeFile(input: FileAnalysisInput): Promise<FileAnalysisResult> {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pr-review-cs-'));
    try {
      const normalizedRel = input.filePath.replace(/\\/g, '/').replace(/^\/+/, '');
      const fullPath = path.join(tmpDir, normalizedRel);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, input.content, 'utf8');

      const results = await this.analyzeProject(tmpDir, [normalizedRel]);
      return (
        results[0] ?? {
          filePath: input.filePath,
          language: 'csharp',
          analyzer: 'roslyn',
          symbols: [],
          imports: [],
          references: [],
        }
      );
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }

  /**
   * Runs Roslyn semantic analysis across a set of C# files in a project root,
   * enabling cross-file symbol and reference resolution.
   */
  async analyzeProject(
    rootPath: string,
    filePaths: string[],
  ): Promise<FileAnalysisResult[]> {
    if (filePaths.length === 0) {
      return [];
    }

    const args = [this.dllPath, '--root', rootPath];
    for (const filePath of filePaths) {
      args.push('--file', filePath);
    }

    const { stdout } = await execFileAsync('dotnet', args, {
      maxBuffer: MAX_BUFFER_BYTES,
    });

    const parsed = JSON.parse(stdout) as FileAnalysisResult[];
    return parsed;
  }

  getCsprojPath(): string {
    return this.csprojPath;
  }
}
