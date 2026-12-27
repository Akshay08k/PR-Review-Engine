import { DiffHunk } from '../../infrastructure/git/diff-parser';
import { ChangedSymbolRef } from '../pr-integration/git-provider.types';

export interface SlicedExcerpt {
  excerpt: string;
  startLine: number;
  endLine: number;
}

interface LineRange {
  start: number;
  end: number;
}

function mergeRanges(ranges: LineRange[], maxLine: number): LineRange[] {
  if (ranges.length === 0 || maxLine <= 0) {
    return [];
  }
  const normalized = ranges
    .map((r) => ({
      start: Math.max(1, Math.min(r.start, maxLine)),
      end: Math.max(1, Math.min(r.end, maxLine)),
    }))
    .filter((r) => r.end >= r.start)
    .sort((a, b) => a.start - b.start);

  const merged: LineRange[] = [];
  for (const r of normalized) {
    const prev = merged[merged.length - 1];
    if (prev && r.start <= prev.end + 3) {
      prev.end = Math.max(prev.end, r.end);
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

function formatLineWindows(
  lines: string[],
  ranges: LineRange[],
  maxChars: number,
): SlicedExcerpt {
  const merged = mergeRanges(ranges, lines.length);
  if (merged.length === 0) {
    const fallbackLines = lines.slice(0, 80);
    const numbered = fallbackLines.map((l, idx) => `L${idx + 1}: ${l}`).join('\n');
    return {
      excerpt: numbered.slice(0, maxChars),
      startLine: 1,
      endLine: fallbackLines.length,
    };
  }

  const parts: string[] = [];
  let charCount = 0;
  let firstLine = merged[0].start;
  let lastLine = merged[0].end;

  for (let i = 0; i < merged.length; i++) {
    const range = merged[i];
    if (i > 0) {
      parts.push('...');
    }
    const block: string[] = [];
    for (let ln = range.start; ln <= range.end; ln++) {
      block.push(`L${ln}: ${lines[ln - 1] ?? ''}`);
    }
    const joined = block.join('\n');
    if (charCount > 0 && charCount + joined.length > maxChars) {
      break;
    }
    parts.push(joined);
    charCount += joined.length;
    if (i === 0) {
      firstLine = range.start;
    }
    lastLine = range.end;
  }

  return {
    excerpt: parts.join('\n').slice(0, maxChars),
    startLine: firstLine,
    endLine: lastLine,
  };
}

/**
 * Extracts hunk-centered and enclosing-symbol line windows from a modified source file,
 * keeping top imports/namespace declarations alongside exact changed method/class bodies.
 */
export function sliceChangedFileContext(params: {
  fullText: string;
  hunks: DiffHunk[];
  changedSymbols: ChangedSymbolRef[];
  maxChars?: number;
}): SlicedExcerpt {
  const lines = params.fullText.split(/\r?\n/);
  const maxChars = params.maxChars ?? 8000;
  if (lines.length === 0) {
    return { excerpt: '', startLine: 1, endLine: 1 };
  }

  const ranges: LineRange[] = [];
  // Keep file imports / class header context
  ranges.push({ start: 1, end: Math.min(25, lines.length) });

  // Add enclosing method/class/function bodies overlapping diff hunks
  for (const sym of params.changedSymbols) {
    const span = sym.endLine - sym.startLine + 1;
    if (span <= 100) {
      ranges.push({
        start: sym.startLine - 4,
        end: sym.endLine + 4,
      });
    } else {
      // Large container symbol: keep its header + hunk windows inside it
      ranges.push({ start: sym.startLine, end: sym.startLine + 15 });
    }
  }

  // Always include hunk-centered windows so edits outside symbol ranges (routes/decorators/etc.) are captured
  for (const hunk of params.hunks) {
    const start = Math.max(1, hunk.newStart - 12);
    const end = hunk.newStart + Math.max(1, hunk.newLines) + 12;
    ranges.push({ start, end });
  }

  return formatLineWindows(lines, ranges, maxChars);
}

/**
 * Extracts compact line windows around specific call sites, route handlers, or references.
 */
export function sliceAroundLines(params: {
  fullText: string;
  focusLines: number[];
  includeHeader?: boolean;
  radiusBefore?: number;
  radiusAfter?: number;
  maxChars?: number;
}): SlicedExcerpt {
  const lines = params.fullText.split(/\r?\n/);
  const maxChars = params.maxChars ?? 5000;
  const before = params.radiusBefore ?? 10;
  const after = params.radiusAfter ?? 16;

  const ranges: LineRange[] = [];
  if (params.includeHeader !== false) {
    ranges.push({ start: 1, end: Math.min(20, lines.length) });
  }

  for (const ln of params.focusLines) {
    if (ln > 0) {
      ranges.push({ start: ln - before, end: ln + after });
    }
  }

  return formatLineWindows(lines, ranges, maxChars);
}

const GENERIC_ROUTE_SEGMENTS = new Set([
  'team',
  'requests',
  'request',
  'list',
  'create',
  'update',
  'delete',
  'approve',
  'reject',
  'withdraw',
  'finalize',
  'override',
  'mine',
  'status',
  'items',
]);

/**
 * Extracts API route/path tokens and domain contract symbol names from changed file paths and diffs
 * to discover cross-layer contract counterparts (e.g. controllers <-> API clients/DTOs).
 */
export function extractContractSignals(params: {
  filePath: string;
  patchOrContent: string;
  changedSymbols: ChangedSymbolRef[];
}): {
  routeTerms: string[];
  domainTypeTerms: string[];
} {
  const routeTerms = new Set<string>();
  const domainTypeTerms = new Set<string>();

  const routeRegexes = [
    /\/api\/([A-Za-z0-9_-]+)/gi,
    /['"`]\/([A-Za-z0-9_-]{4,})(?:\/[A-Za-z0-9_{}-]+)*['"`]/g,
    /\[(?:Route)\(\s*"([^"]+)"\s*\)\]/gi,
    /@(?:Controller)\(\s*['"`]([^'"`]+)['"`]\s*\)/gi,
  ];

  for (const re of routeRegexes) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(params.patchOrContent)) !== null) {
      const segment = match[1]?.replace(/^\//, '').split('/')[0]?.toLowerCase();
      if (
        segment &&
        segment.length >= 4 &&
        !segment.startsWith('[') &&
        !GENERIC_ROUTE_SEGMENTS.has(segment)
      ) {
        routeTerms.add(segment);
      }
    }
  }

  // Also derive controller/api resource root from file name (e.g. ResignationsController -> resignations, resignationApi -> resignation)
  const base = params.filePath.split('/').pop() ?? '';
  const stem = base.replace(/\.(cs|ts|tsx|js|jsx|py|go)$/i, '');
  const stripped = stem.replace(
    /(Controller|Controllers|Repository|Repositories|Service|Services|Mapper|Dto|Dtos|Api|Handler|List)$/i,
    '',
  );
  if (stripped.length >= 4) {
    domainTypeTerms.add(stripped);
  }

  for (const sym of params.changedSymbols) {
    if (
      sym.name.length >= 5 &&
      (sym.kind === 'class' ||
        sym.kind === 'interface' ||
        sym.kind === 'type')
    ) {
      domainTypeTerms.add(sym.name);
    }
  }

  return {
    routeTerms: Array.from(routeTerms).slice(0, 5),
    domainTypeTerms: Array.from(domainTypeTerms).slice(0, 5),
  };
}
