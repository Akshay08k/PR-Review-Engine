import * as path from 'node:path';
import { SupportedLanguage } from './code-understanding.types';

const EXTENSION_MAP: Record<string, SupportedLanguage> = {
  '.ts': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.tsx': 'tsx',
  '.js': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.jsx': 'javascript',
  '.cs': 'csharp',
  '.py': 'python',
  '.go': 'go',
  '.rs': 'rust',
  '.java': 'java',
};

/**
 * Detects programming language from file path extension and optional content signals.
 */
export function detectLanguage(
  filePath: string,
  content?: string,
): SupportedLanguage {
  const ext = path.posix.extname(filePath.replace(/\\/g, '/')).toLowerCase();
  if (ext && EXTENSION_MAP[ext]) {
    return EXTENSION_MAP[ext];
  }

  if (content) {
    const firstLine = content.split(/\r?\n/, 1)[0]?.trim() ?? '';
    if (firstLine.startsWith('#!')) {
      if (firstLine.includes('python')) return 'python';
      if (firstLine.includes('node') || firstLine.includes('deno')) {
        return 'javascript';
      }
    }
  }

  return 'unknown';
}
