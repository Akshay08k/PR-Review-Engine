import * as path from 'node:path';
import {
  ImpactEvidence,
  ImpactLevel,
  ImpactReasonType,
} from './impact-analysis.types';

/**
 * Checks whether a repository file path follows common test file conventions.
 */
export function isTestFilePath(filePath: string): boolean {
  const lower = filePath.replace(/\\/g, '/').toLowerCase();
  const base = path.posix.basename(lower);
  return (
    lower.includes('.spec.') ||
    lower.includes('.test.') ||
    lower.startsWith('test/') ||
    lower.startsWith('tests/') ||
    lower.includes('/test/') ||
    lower.includes('/tests/') ||
    lower.endsWith('tests.cs') ||
    base.startsWith('test_')
  );
}

/**
 * Extracts a logical module/component name from a repository file path.
 */
export function extractComponentName(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = normalized.split('/');
  if (parts.length <= 1) {
    return 'root';
  }
  if ((parts[0] === 'src' || parts[0] === 'app' || parts[0] === 'lib') && parts.length >= 3) {
    return parts[1];
  }
  return parts[0];
}

/**
 * Computes a deterministic impact score (0..100) and level from relationship distance,
 * caller/dependent evidence types, and evidence count.
 */
export function scoreImpactCandidate(params: {
  distance: number;
  reasons: Set<ImpactReasonType>;
  evidenceCount: number;
}): { impactScore: number; impactLevel: ImpactLevel } {
  const baseByDistance =
    params.distance <= 1 ? 70 : params.distance === 2 ? 45 : 25;

  let bonus = 0;
  if (params.reasons.has('direct_caller')) {
    bonus += 15;
  }
  if (params.reasons.has('direct_dependent')) {
    bonus += 5;
  }
  if (params.reasons.has('affected_test')) {
    bonus += 5;
  }
  bonus += Math.min(10, Math.max(0, params.evidenceCount - 1) * 5);

  const impactScore = Math.min(100, baseByDistance + bonus);
  const impactLevel: ImpactLevel =
    impactScore >= 70 ? 'high' : impactScore >= 40 ? 'medium' : 'low';

  return { impactScore, impactLevel };
}

/**
 * Builds an evidence-backed human-readable explanation citing exact files and lines.
 */
export function buildImpactExplanation(
  filePath: string,
  distance: number,
  evidence: ImpactEvidence[],
): string {
  const primary = evidence[0];
  if (!primary) {
    return `${filePath} is potentially affected at relationship distance ${distance}.`;
  }
  const extra =
    evidence.length > 1 ? ` (+${evidence.length - 1} additional reference(s))` : '';
  return `${primary.explanation}${extra}`;
}
