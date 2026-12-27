import { HttpStatus, Injectable } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { AppError } from '../../../infrastructure/errors/app.error';
import { TextSearchMatch } from './knowledge.types';

const execFileAsync = promisify(execFile);
const MAX_BUFFER_BYTES = 10 * 1024 * 1024;

function resolveRipgrepBinary(): string {
  const arch = process.env.npm_config_arch || process.arch;
  const binName = process.platform === 'win32' ? 'rg.exe' : 'rg';
  const platformPkg = `@vscode/ripgrep-${process.platform}-${arch}`;
  try {
    return require.resolve(`${platformPkg}/bin/${binName}`);
  } catch {
    return 'rg';
  }
}

const rgBinaryPath = resolveRipgrepBinary();

export interface RipgrepSearchOptions {
  query: string;
  caseSensitive?: boolean;
  glob?: string;
  maxResults?: number;
  commitSha?: string;
}

@Injectable()
export class RipgrepSearchService {
  /**
   * Executes fast repository text search using ripgrep (--json) without shell interpolation.
   */
  async search(
    repoPath: string,
    options: RipgrepSearchOptions,
  ): Promise<TextSearchMatch[]> {
    const maxResults = Math.min(Math.max(options.maxResults ?? 100, 1), 500);
    const args = [
      '--json',
      '--line-number',
      '--no-heading',
      '--fixed-strings',
      '--max-count',
      String(maxResults),
    ];

    if (!options.caseSensitive) {
      args.push('--ignore-case');
    }
    if (options.glob) {
      args.push('--glob', options.glob);
    }

    args.push('--', options.query, '.');

    try {
      const { stdout } = await execFileAsync(rgBinaryPath, args, {
        cwd: repoPath,
        maxBuffer: MAX_BUFFER_BYTES,
      });
      return this.parseJsonLines(stdout, maxResults);
    } catch (err) {
      // ripgrep exits with code 1 when no matches are found
      const exitCode = (err as { code?: number | string }).code;
      if (exitCode === 1) {
        return [];
      }
      const message =
        err instanceof Error ? err.message : 'ripgrep search failed';
      throw new AppError(
        `Repository text search failed: ${message}`,
        'RIPGREP_SEARCH_FAILED',
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  private parseJsonLines(stdout: string, maxResults: number): TextSearchMatch[] {
    const matches: TextSearchMatch[] = [];
    for (const line of stdout.split(/\r?\n/)) {
      if (!line.trim()) {
        continue;
      }
      let event: {
        type?: string;
        data?: {
          path?: { text?: string };
          lines?: { text?: string };
          line_number?: number;
          submatches?: Array<{ start?: number }>;
        };
      };
      try {
        event = JSON.parse(line);
      } catch {
        continue;
      }
      if (event.type !== 'match' || !event.data) {
        continue;
      }
      const rawPath = event.data.path?.text ?? '';
      const normalizedPath = rawPath.replace(/\\/g, '/').replace(/^\.\//, '');
      const lineNumber = event.data.line_number ?? 0;
      const column = (event.data.submatches?.[0]?.start ?? 0) + 1;
      const lineText = (event.data.lines?.text ?? '').replace(/\r?\n$/, '');

      matches.push({
        filePath: normalizedPath,
        line: lineNumber,
        column,
        lineText,
      });

      if (matches.length >= maxResults) {
        break;
      }
    }
    return matches;
  }
}
