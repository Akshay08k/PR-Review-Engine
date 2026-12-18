import { Injectable } from '@nestjs/common';
import { DiffHunk, GitFileDiff } from '../../infrastructure/git/diff-parser';
import { GitService } from '../../infrastructure/git/git.service';
import { CodeUnderstandingService } from '../repository-intelligence/code-understanding/code-understanding.service';
import { RepositoryKnowledgeService } from '../repository-intelligence/knowledge/repository-knowledge.service';
import { ChangedSymbolRef } from './git-provider.types';

@Injectable()
export class PrSymbolMapper {
  constructor(
    private readonly knowledge: RepositoryKnowledgeService,
    private readonly codeUnderstanding: CodeUnderstandingService,
    private readonly git: GitService,
  ) {}

  /**
   * Maps diff hunks to affected symbols in the head (or base for deletions) revision.
   * Uses indexed Repository Intelligence first and falls back to on-demand parsing if needed.
   */
  async mapChangedSymbols(
    repositoryId: string,
    repoPath: string,
    baseCommitSha: string,
    headCommitSha: string,
    diffs: GitFileDiff[],
  ): Promise<Map<string, ChangedSymbolRef[]>> {
    const result = new Map<string, ChangedSymbolRef[]>();
    if (diffs.length === 0) {
      return result;
    }

    // Ensure head revision is indexed when possible so symbol queries come from Repository Intelligence
    const freshness = await this.knowledge.checkFreshness(
      repositoryId,
      headCommitSha,
    );
    if (!freshness.indexed) {
      await this.knowledge.indexRevision(repositoryId, headCommitSha);
    }

    for (const diff of diffs) {
      if (diff.hunks.length === 0) {
        result.set(diff.filePath, []);
        continue;
      }

      const targetSha =
        diff.changeType === 'deleted' ? baseCommitSha : headCommitSha;
      const targetPath =
        diff.changeType === 'deleted'
          ? (diff.previousPath ?? diff.filePath)
          : diff.filePath;

      const symbols = await this.loadSymbolsForFile(
        repositoryId,
        repoPath,
        targetSha,
        targetPath,
        diff.changeType !== 'deleted',
      );

      const overlapping = symbols.filter((sym) =>
        this.overlapsAnyHunk(
          sym.startLine,
          sym.endLine,
          diff.hunks,
          diff.changeType === 'deleted',
        ),
      );

      result.set(diff.filePath, overlapping);
    }

    return result;
  }

  private async loadSymbolsForFile(
    repositoryId: string,
    repoPath: string,
    commitSha: string,
    filePath: string,
    preferIndex: boolean,
  ): Promise<ChangedSymbolRef[]> {
    if (preferIndex) {
      const indexed = await this.knowledge.searchSymbols(
        repositoryId,
        commitSha,
        '',
        undefined,
        200,
      );
      const fileSymbols = indexed.filter((s) => s.filePath === filePath);
      if (fileSymbols.length > 0) {
        return fileSymbols.map((s) => ({
          symbolId: s.id,
          name: s.name,
          kind: s.kind,
          containerName: s.containerName,
          startLine: s.startLine,
          endLine: s.endLine,
        }));
      }
    }

    try {
      const buf = await this.git.readFileAtRevision(repoPath, commitSha, filePath);
      const analyzed = await this.codeUnderstanding.analyzeFile(
        filePath,
        buf.toString('utf8'),
      );
      return analyzed.symbols.map((s) => ({
        name: s.name,
        kind: s.kind,
        containerName: s.containerName ?? null,
        startLine: s.startLine,
        endLine: s.endLine,
      }));
    } catch {
      return [];
    }
  }

  private overlapsAnyHunk(
    symStart: number,
    symEnd: number,
    hunks: DiffHunk[],
    useOldRange: boolean,
  ): boolean {
    for (const hunk of hunks) {
      const changedLines = this.extractChangedLineNumbers(hunk, useOldRange);
      for (const line of changedLines) {
        if (line >= symStart && line <= symEnd) {
          return true;
        }
      }
    }
    return false;
  }

  private extractChangedLineNumbers(
    hunk: DiffHunk,
    useOldRange: boolean,
  ): number[] {
    if (!hunk.patch) {
      const start = useOldRange ? hunk.oldStart : hunk.newStart;
      const lineCount = useOldRange ? hunk.oldLines : hunk.newLines;
      const lines: number[] = [];
      for (let i = 0; i < Math.max(lineCount, 1); i++) {
        lines.push(start + i);
      }
      return lines;
    }

    const lines: number[] = [];
    let oldLine = hunk.oldStart;
    let newLine = hunk.newStart;

    for (const rawLine of hunk.patch.split(/\r?\n/)) {
      if (rawLine.startsWith(' ')) {
        oldLine += 1;
        newLine += 1;
      } else if (rawLine.startsWith('+')) {
        if (!useOldRange) {
          lines.push(newLine);
        }
        newLine += 1;
      } else if (rawLine.startsWith('-')) {
        if (useOldRange) {
          lines.push(oldLine);
        } else {
          lines.push(Math.max(newLine, 1));
        }
        oldLine += 1;
      }
    }
    return lines;
  }
}
