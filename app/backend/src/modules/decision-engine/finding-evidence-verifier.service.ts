import { Injectable, Optional } from '@nestjs/common';
import { GitService } from '../../infrastructure/git/git.service';
import { redactSecrets } from '../../infrastructure/security/secret-redactor';
import { PreparedContextBundle } from '../context-engine/context-engine.types';
import { IndexedSymbolRecord } from '../repository-intelligence/knowledge/knowledge.types';
import { RepositoryKnowledgeService } from '../repository-intelligence/knowledge/repository-knowledge.service';
import { RepositoryIntelligenceService } from '../repository-intelligence/repository-intelligence.service';
import {
  EvidenceCalibrationMetrics,
  EvidenceCalibrationRejectedCandidate,
  EvidenceVerificationDetail,
  FindingConfidence,
  ReviewFinding,
} from './decision-engine.types';

export interface VerifyFindingsResult {
  findings: ReviewFinding[];
  metrics: EvidenceCalibrationMetrics;
  verificationLimitations: string[];
}

interface LoadedSourceFile {
  commitSha: string;
  rawText: string;
  lines: string[];
}

const STOP_WORDS = new Set([
  'this',
  'that',
  'with',
  'from',
  'into',
  'when',
  'where',
  'which',
  'there',
  'their',
  'without',
  'using',
  'used',
  'should',
  'could',
  'would',
  'because',
  'might',
  'potential',
  'missing',
  'invalid',
  'change',
  'changes',
  'changed',
  'method',
  'function',
  'class',
  'file',
  'code',
  'line',
  'null',
  'true',
  'false',
]);

@Injectable()
export class FindingEvidenceVerifier {
  constructor(
    @Optional() private readonly repoService?: RepositoryIntelligenceService,
    @Optional() private readonly knowledge?: RepositoryKnowledgeService,
    @Optional() private readonly git?: GitService,
  ) {}

  /**
   * Deterministically verifies every AI-reasoned finding against actual repository source files,
   * line bounds, code snippets, and indexed AST/Roslyn symbols before scoring or persistence.
   * Deterministic findings pass through unchanged.
   */
  async verifyFindings(params: {
    findings: ReviewFinding[];
    contextBundle: PreparedContextBundle;
    baseCommitSha?: string;
  }): Promise<VerifyFindingsResult> {
    const fileCache = new Map<string, LoadedSourceFile | null>();
    const symbolCache = new Map<string, IndexedSymbolRecord[]>();
    let resolvedRepoRoot: string | null | undefined;

    const resolveRepoRoot = async (): Promise<string | null> => {
      if (resolvedRepoRoot !== undefined) {
        return resolvedRepoRoot;
      }
      if (!this.repoService || !this.git) {
        resolvedRepoRoot = null;
        return null;
      }
      try {
        const repo = await this.repoService.getRepositoryOrThrow(
          params.contextBundle.repositoryId,
        );
        resolvedRepoRoot = repo.rootPath;
        return resolvedRepoRoot;
      } catch {
        resolvedRepoRoot = null;
        return null;
      }
    };

    const loadAuthoritativeFile = async (
      filePath: string,
    ): Promise<LoadedSourceFile | null> => {
      if (fileCache.has(filePath)) {
        return fileCache.get(filePath) ?? null;
      }
      const rootPath = await resolveRepoRoot();
      if (!rootPath || !this.git) {
        fileCache.set(filePath, null);
        return null;
      }

      const commitsToTry = [params.contextBundle.headCommitSha];
      if (
        params.baseCommitSha &&
        params.baseCommitSha !== params.contextBundle.headCommitSha
      ) {
        commitsToTry.push(params.baseCommitSha);
      }

      for (const sha of commitsToTry) {
        try {
          const buf = await this.git.readFileAtRevision(rootPath, sha, filePath);
          const rawText = buf.toString('utf8');
          const loaded: LoadedSourceFile = {
            commitSha: sha,
            rawText,
            lines: rawText.split(/\r?\n/),
          };
          fileCache.set(filePath, loaded);
          return loaded;
        } catch {
          // Try fallback baseCommitSha if deleted at headCommitSha
        }
      }

      fileCache.set(filePath, null);
      return null;
    };

    const loadFileSymbols = async (
      commitSha: string,
      filePath: string,
    ): Promise<IndexedSymbolRecord[]> => {
      if (!this.knowledge) {
        return [];
      }
      const cacheKey = `${commitSha}:${filePath}`;
      if (symbolCache.has(cacheKey)) {
        return symbolCache.get(cacheKey)!;
      }
      try {
        const symbols = await this.knowledge.findSymbolsInFile(
          params.contextBundle.repositoryId,
          commitSha,
          filePath,
        );
        symbolCache.set(cacheKey, symbols);
        return symbols;
      } catch {
        symbolCache.set(cacheKey, []);
        return [];
      }
    };

    const verifiedFindings: ReviewFinding[] = [];
    const rejectedCandidates: EvidenceCalibrationRejectedCandidate[] = [];
    let totalAiCandidates = 0;
    let verifiedCount = 0;
    let downgradedCount = 0;
    let rejectedCount = 0;
    let promotedCriticalCount = 0;

    for (const finding of params.findings) {
      if (finding.origin !== 'ai_reasoned') {
        verifiedFindings.push(finding);
        continue;
      }

      totalAiCandidates += 1;
      const primary = finding.evidence[0];
      const filePath = primary?.filePath?.trim();
      if (!filePath) {
        rejectedCount += 1;
        rejectedCandidates.push({
          title: finding.title,
          reason: 'Rejected: finding omitted a target filePath.',
        });
        continue;
      }

      const rootPath = await resolveRepoRoot();
      const loadedFile = await loadAuthoritativeFile(filePath);

      if (rootPath !== null && !loadedFile) {
        // Authoritative Git check ran and confirmed file does not exist at head or base revision
        rejectedCount += 1;
        rejectedCandidates.push({
          title: finding.title,
          filePath,
          reason: `Rejected: file '${filePath}' does not exist at head commit ${params.contextBundle.headCommitSha.slice(0, 7)}${params.baseCommitSha ? ` or base commit ${params.baseCommitSha.slice(0, 7)}` : ''}.`,
        });
        continue;
      }

      if (!loadedFile) {
        // No Git repository wired (e.g. standalone unit tests or unpersisted fixture):
        // verify file presence in context bundle and mark downgraded/unverified so criticals cannot escalate.
        const matchingItems = params.contextBundle.items.filter(
          (i) => i.filePath === filePath,
        );
        if (matchingItems.length === 0) {
          rejectedCount += 1;
          rejectedCandidates.push({
            title: finding.title,
            filePath,
            reason: `Rejected: '${filePath}' was not present in prepared context or repository.`,
          });
          continue;
        }

        const downgradedConfidence = downgradeConfidence(finding.confidence);
        downgradedCount += 1;
        verifiedFindings.push({
          ...finding,
          classification: 'potential_concern',
          confidence: downgradedConfidence,
          evidenceVerification: {
            status: 'downgraded',
            fileExists: true,
            lineRangeValid: false,
            snippetMatched: false,
            symbolVerified: primary?.symbolName ? false : 'not_applicable',
            notes: [
              'Full repository source was unavailable for line-bound and snippet verification; confidence downgraded.',
            ],
          },
        });
        continue;
      }

      // Authoritative Git file content available: validate lines, snippet, and symbol claims.
      const totalLines = loadedFile.lines.length;
      const startLine = primary?.startLine;
      const endLine = primary?.endLine;
      const notes: string[] = [];

      if (startLine !== undefined) {
        if (
          !Number.isInteger(startLine) ||
          startLine < 1 ||
          startLine > totalLines
        ) {
          rejectedCount += 1;
          rejectedCandidates.push({
            title: finding.title,
            filePath,
            reason: `Rejected: fabricated/out-of-bounds line ${startLine} in '${filePath}' (${totalLines} lines).`,
          });
          continue;
        }
        if (
          endLine !== undefined &&
          (!Number.isInteger(endLine) || endLine < startLine || endLine > totalLines)
        ) {
          rejectedCount += 1;
          rejectedCandidates.push({
            title: finding.title,
            filePath,
            reason: `Rejected: invalid line range L${startLine}-L${endLine} in '${filePath}' (${totalLines} lines).`,
          });
          continue;
        }
      }

      const lineRangeValid = startLine !== undefined;
      if (!lineRangeValid) {
        notes.push(
          'Finding omitted a specific line number; anchored only at file level.',
        );
      }

      // Validate explicit snippet claim against source text
      let explicitSnippetMatched = false;
      let snippetMismatchDowngrade = false;
      const claimedSnippet = primary?.snippet?.trim();
      if (claimedSnippet && claimedSnippet.length >= 3) {
        const localWindowText = buildLineWindow(
          loadedFile.lines,
          startLine ?? 1,
          endLine ?? startLine ?? totalLines,
          lineRangeValid ? 8 : totalLines,
        );
        if (matchesNormalizedSnippet(localWindowText, claimedSnippet)) {
          explicitSnippetMatched = true;
        } else if (matchesNormalizedSnippet(loadedFile.rawText, claimedSnippet)) {
          snippetMismatchDowngrade = true;
          notes.push(
            `Claimed snippet exists in '${filePath}' outside the cited line range L${startLine ?? '?'}.`,
          );
        } else {
          rejectedCount += 1;
          rejectedCandidates.push({
            title: finding.title,
            filePath,
            reason: `Rejected: claimed code snippet does not exist in '${filePath}'.`,
          });
          continue;
        }
      }

      // Validate claimed symbol against AST/Roslyn symbols and file source
      let symbolVerified: boolean | 'not_applicable' = 'not_applicable';
      let symbolLocationDowngrade = false;
      const claimedSymbol = primary?.symbolName?.trim();
      if (claimedSymbol) {
        const indexedSymbols = await loadFileSymbols(
          loadedFile.commitSha,
          filePath,
        );
        const symbolCheck = verifySymbolAgainstFile(
          claimedSymbol,
          indexedSymbols,
          loadedFile.rawText,
          startLine,
        );
        if (!symbolCheck.exists) {
          rejectedCount += 1;
          rejectedCandidates.push({
            title: finding.title,
            filePath,
            reason: `Rejected: claimed symbol '${claimedSymbol}' does not exist in '${filePath}'.`,
          });
          continue;
        }
        symbolVerified = true;
        if (symbolCheck.locationMismatchNote) {
          symbolLocationDowngrade = true;
          notes.push(symbolCheck.locationMismatchNote);
        }
      }

      // Extract grounded snippet window if AI omitted snippet and lineRangeValid
      let resolvedSnippet = claimedSnippet
        ? redactSecrets(claimedSnippet).redactedText
        : undefined;
      let localKeywordCorrelation = true;
      if (!resolvedSnippet && startLine !== undefined) {
        const extracted = buildLineWindow(
          loadedFile.lines,
          startLine,
          endLine ?? startLine,
          2,
        ).trim();
        if (extracted) {
          resolvedSnippet = redactSecrets(extracted).redactedText.slice(0, 400);
        }
        const widerWindow = buildLineWindow(
          loadedFile.lines,
          startLine,
          endLine ?? startLine,
          10,
        );
        localKeywordCorrelation = hasLexicalOverlap(
          `${finding.title} ${finding.description} ${primary?.explanation ?? ''}`,
          widerWindow,
        );
        if (!localKeywordCorrelation) {
          notes.push(
            `Low lexical correlation between finding narrative and source around L${startLine}.`,
          );
        }
      }

      const snippetMatched = explicitSnippetMatched;
      const hasDowngradeCondition =
        !lineRangeValid ||
        snippetMismatchDowngrade ||
        symbolLocationDowngrade ||
        !localKeywordCorrelation;

      if (hasDowngradeCondition) {
        downgradedCount += 1;
        const verification: EvidenceVerificationDetail = {
          status: 'downgraded',
          fileExists: true,
          lineRangeValid,
          snippetMatched,
          symbolVerified,
          notes,
        };
        verifiedFindings.push({
          ...finding,
          classification: 'potential_concern',
          confidence: downgradeConfidence(finding.confidence),
          evidence: [
            {
              ...primary,
              ...(resolvedSnippet ? { snippet: resolvedSnippet } : {}),
            },
            ...finding.evidence.slice(1),
          ],
          evidenceVerification: verification,
        });
        continue;
      }

      // Verified against real file + line range (+ matched snippet and/or verified symbol)
      verifiedCount += 1;
      let nextClassification = finding.classification;
      const strictBlockerQualified =
        finding.severity === 'critical' &&
        finding.confidence === 'high' &&
        lineRangeValid &&
        (explicitSnippetMatched || symbolVerified === true);

      if (strictBlockerQualified) {
        nextClassification = 'confirmed_finding';
        promotedCriticalCount += 1;
        notes.push(
          'Promoted critical finding to confirmed_finding after strict file, line, and snippet/symbol verification.',
        );
      } else if (finding.severity === 'critical') {
        nextClassification = 'potential_concern';
        notes.push(
          'Critical finding verified at file/line level but kept as potential_concern (requires high confidence plus exact snippet/symbol verification for blocker override).',
        );
      } else {
        notes.push(
          `Verified against '${filePath}' at ${loadedFile.commitSha.slice(0, 7)}.`,
        );
      }

      const verification: EvidenceVerificationDetail = {
        status: 'verified',
        fileExists: true,
        lineRangeValid: true,
        snippetMatched: explicitSnippetMatched || Boolean(resolvedSnippet),
        symbolVerified,
        notes,
      };

      verifiedFindings.push({
        ...finding,
        classification: nextClassification,
        evidence: [
          {
            ...primary,
            ...(resolvedSnippet ? { snippet: resolvedSnippet } : {}),
          },
          ...finding.evidence.slice(1),
        ],
        evidenceVerification: verification,
      });
    }

    const verificationLimitations: string[] = [];
    if (rejectedCount > 0) {
      verificationLimitations.push(
        `Evidence verification rejected ${rejectedCount} unsupported AI finding candidate(s) with invalid file, line, snippet, or symbol claims.`,
      );
    }
    if (downgradedCount > 0) {
      verificationLimitations.push(
        `Evidence verification downgraded confidence on ${downgradedCount} AI finding(s) lacking exact line/snippet corroboration.`,
      );
    }

    return {
      findings: verifiedFindings,
      metrics: {
        totalAiCandidates,
        verifiedCount,
        downgradedCount,
        rejectedCount,
        promotedCriticalCount,
        rejectedCandidates,
      },
      verificationLimitations,
    };
  }
}

function downgradeConfidence(confidence: FindingConfidence): FindingConfidence {
  if (confidence === 'high') {
    return 'medium';
  }
  return 'low';
}

function buildLineWindow(
  lines: string[],
  startLine: number,
  endLine: number,
  radius: number,
): string {
  const from = Math.max(0, startLine - 1 - radius);
  const to = Math.min(lines.length - 1, endLine - 1 + radius);
  return lines.slice(from, to + 1).join('\n');
}

function normalizeCodeText(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*[+-](?=\s|\S)/, '').trim())
    .filter((line) => line.length > 0)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchesNormalizedSnippet(haystack: string, needle: string): boolean {
  const normNeedle = normalizeCodeText(needle);
  if (!normNeedle) {
    return false;
  }
  const normHaystack = normalizeCodeText(haystack);
  if (normHaystack.includes(normNeedle)) {
    return true;
  }

  // Fallback for multi-line snippets where intermediate lines were condensed
  const needleLines = needle
    .split(/\r?\n/)
    .map((l) => normalizeCodeText(l))
    .filter((l) => l.length >= 6);
  if (needleLines.length >= 2) {
    const matchedLines = needleLines.filter((l) => normHaystack.includes(l));
    return matchedLines.length / needleLines.length >= 0.7;
  }
  return false;
}

function verifySymbolAgainstFile(
  claimedSymbol: string,
  indexedSymbols: IndexedSymbolRecord[],
  rawText: string,
  claimedLine?: number,
): { exists: boolean; locationMismatchNote?: string } {
  const normalized = claimedSymbol.replace(/\(\)$/, '').trim();
  const unqualified = normalized.includes('.')
    ? normalized.split('.').pop()!.trim()
    : normalized;
  const escaped = unqualified.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const identRegex = new RegExp(`\\b${escaped}\\b`);

  const indexedMatches = indexedSymbols.filter(
    (s) =>
      s.name === normalized ||
      s.name === unqualified ||
      (s.containerName && `${s.containerName}.${s.name}` === normalized),
  );

  if (indexedMatches.length > 0) {
    if (claimedLine !== undefined) {
      const nearAny = indexedMatches.some(
        (s) =>
          claimedLine >= Math.max(1, s.startLine - 5) &&
          claimedLine <= s.endLine + 5,
      );
      if (!nearAny) {
        const ranges = indexedMatches
          .slice(0, 2)
          .map((s) => `L${s.startLine}-L${s.endLine}`)
          .join(', ');
        return {
          exists: true,
          locationMismatchNote: `Symbol '${claimedSymbol}' exists at ${ranges} rather than claimed line L${claimedLine}.`,
        };
      }
    }
    return { exists: true };
  }

  if (identRegex.test(rawText)) {
    return { exists: true };
  }

  return { exists: false };
}

function hasLexicalOverlap(narrative: string, sourceWindow: string): boolean {
  const tokens = Array.from(
    new Set(
      narrative
        .toLowerCase()
        .split(/[^a-z0-9_]+/)
        .filter((t) => t.length >= 4 && !STOP_WORDS.has(t)),
    ),
  );
  if (tokens.length === 0) {
    return true;
  }
  const sourceLower = sourceWindow.toLowerCase();
  return tokens.some((tok) => sourceLower.includes(tok));
}
