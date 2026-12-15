import { createHash } from 'node:crypto';

/**
 * Computes a deterministic SHA-256 hex digest for file contents.
 */
export function hashContent(content: Buffer | string): string {
  return createHash('sha256').update(content).digest('hex');
}
