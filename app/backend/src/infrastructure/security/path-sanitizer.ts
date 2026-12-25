import { HttpStatus } from '@nestjs/common';
import * as path from 'node:path';
import { AppError } from '../errors/app.error';

const SAFE_GIT_REF_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

/**
 * Validates that a Git ref/SHA is syntactically safe and cannot inject CLI options.
 */
export function assertSafeGitRef(ref: string): string {
  const trimmed = ref.trim();
  if (
    !trimmed ||
    trimmed.includes('\0') ||
    trimmed.includes('..') ||
    trimmed.startsWith('-') ||
    !SAFE_GIT_REF_RE.test(trimmed)
  ) {
    throw new AppError(
      `Invalid or unsafe Git reference: ${ref}`,
      'UNSAFE_GIT_REF',
      HttpStatus.BAD_REQUEST,
    );
  }
  return trimmed;
}

/**
 * Validates that a repository-relative path contains no traversal or null bytes.
 */
export function assertSafeRepoRelativePath(filePath: string): string {
  if (!filePath || filePath.includes('\0')) {
    throw new AppError(
      'Invalid repository file path',
      'UNSAFE_FILE_PATH',
      HttpStatus.BAD_REQUEST,
    );
  }

  const normalized = filePath.replace(/\\/g, '/');
  if (
    normalized.startsWith('/') ||
    /^[A-Za-z]:/.test(normalized) ||
    normalized.split('/').includes('..')
  ) {
    throw new AppError(
      `Path traversal or absolute path is not allowed: ${filePath}`,
      'UNSAFE_FILE_PATH',
      HttpStatus.BAD_REQUEST,
    );
  }

  return normalized;
}

/**
 * Validates a repository root path and enforces optional ALLOWED_REPO_ROOTS allowlist.
 */
export function assertSafeRepositoryRoot(
  rootPath: string,
  allowedRootsCsv?: string,
): string {
  if (!rootPath || rootPath.includes('\0')) {
    throw new AppError(
      'Invalid repository root path',
      'UNSAFE_REPOSITORY_PATH',
      HttpStatus.BAD_REQUEST,
    );
  }

  const resolved = path.resolve(rootPath);

  if (allowedRootsCsv && allowedRootsCsv.trim().length > 0) {
    const allowedRoots = allowedRootsCsv
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0)
      .map((entry) => path.resolve(entry));

    const isAllowed = allowedRoots.some((allowed) => {
      const rel = path.relative(allowed, resolved);
      return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
    });

    if (!isAllowed) {
      throw new AppError(
        `Repository root path is outside ALLOWED_REPO_ROOTS: ${resolved}`,
        'REPOSITORY_PATH_NOT_ALLOWED',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  return resolved;
}
