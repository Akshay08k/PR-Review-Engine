export type DiffChangeType = 'added' | 'modified' | 'deleted' | 'renamed';

export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  header: string;
  patch: string;
}

export interface GitFileDiff {
  filePath: string;
  previousPath: string | null;
  changeType: DiffChangeType;
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
}

const HUNK_HEADER_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;

/**
 * Parses `git diff --unified=3` output into structured per-file diffs and hunks.
 */
export function parseUnifiedDiff(diffText: string): GitFileDiff[] {
  if (!diffText.trim()) {
    return [];
  }

  const lines = diffText.split(/\r?\n/);
  const files: GitFileDiff[] = [];

  let current: GitFileDiff | null = null;
  let currentHunk: DiffHunk | null = null;
  let hunkLines: string[] = [];
  let sawNewFileMode = false;
  let sawDeletedFileMode = false;
  let renameFrom: string | null = null;
  let renameTo: string | null = null;

  const flushHunk = (): void => {
    if (current && currentHunk) {
      currentHunk.patch = hunkLines.join('\n');
      current.hunks.push(currentHunk);
    }
    currentHunk = null;
    hunkLines = [];
  };

  const flushFile = (): void => {
    flushHunk();
    if (current) {
      if (renameFrom && renameTo) {
        current.changeType = 'renamed';
        current.previousPath = renameFrom;
        current.filePath = renameTo;
      } else if (sawNewFileMode) {
        current.changeType = 'added';
      } else if (sawDeletedFileMode) {
        current.changeType = 'deleted';
      }
      files.push(current);
    }
    current = null;
    sawNewFileMode = false;
    sawDeletedFileMode = false;
    renameFrom = null;
    renameTo = null;
  };

  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      flushFile();
      const match = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
      const aPath = match?.[1] ?? '';
      const bPath = match?.[2] ?? aPath;
      current = {
        filePath: bPath,
        previousPath: null,
        changeType: 'modified',
        additions: 0,
        deletions: 0,
        hunks: [],
      };
      continue;
    }

    if (!current) {
      continue;
    }

    if (line.startsWith('new file mode ')) {
      sawNewFileMode = true;
      continue;
    }
    if (line.startsWith('deleted file mode ')) {
      sawDeletedFileMode = true;
      continue;
    }
    if (line.startsWith('rename from ')) {
      renameFrom = line.slice('rename from '.length).trim();
      continue;
    }
    if (line.startsWith('rename to ')) {
      renameTo = line.slice('rename to '.length).trim();
      continue;
    }
    if (line.startsWith('--- ') || line.startsWith('+++ ') || line.startsWith('index ')) {
      continue;
    }

    const hunkMatch = HUNK_HEADER_RE.exec(line);
    if (hunkMatch) {
      flushHunk();
      currentHunk = {
        oldStart: Number(hunkMatch[1]),
        oldLines: hunkMatch[2] !== undefined ? Number(hunkMatch[2]) : 1,
        newStart: Number(hunkMatch[3]),
        newLines: hunkMatch[4] !== undefined ? Number(hunkMatch[4]) : 1,
        header: line,
        patch: '',
      };
      continue;
    }

    if (currentHunk) {
      hunkLines.push(line);
      if (line.startsWith('+') && !line.startsWith('+++')) {
        current.additions += 1;
      } else if (line.startsWith('-') && !line.startsWith('---')) {
        current.deletions += 1;
      }
    }
  }

  flushFile();
  return files;
}
