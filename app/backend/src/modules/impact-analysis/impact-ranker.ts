import * as path from 'node:path';
import { SymbolKind } from '../repository-intelligence/code-understanding/code-understanding.types';
import {
  IndexedImportRecord,
  IndexedReferenceRecord,
} from '../repository-intelligence/knowledge/knowledge.types';
import {
  ImpactEvidence,
  ImpactLevel,
  ImpactReasonType,
} from './impact-analysis.types';

const GENERIC_IDENTIFIERS = new Set([
  'id',
  'name',
  'type',
  'status',
  'data',
  'item',
  'items',
  'value',
  'values',
  'props',
  'state',
  'config',
  'options',
  'result',
  'response',
  'request',
  'index',
  'list',
  'create',
  'update',
  'delete',
  'remove',
  'get',
  'set',
  'add',
  'save',
  'load',
  'init',
  'render',
  'handle',
  'todto',
  'tostring',
  'getall',
  'getallasync',
  'getbyid',
  'getbyidasync',
  'getbyemployeeidasync',
  'getbymanageridasync',
  'createasync',
  'updateasync',
  'deleteasync',
  'map',
  'filter',
  'format',
  'parse',
  'validate',
  'execute',
  'run',
  'apply',
]);

/**
 * Returns true if a symbol name is too generic or short to treat raw syntax-level
 * identifier matches as high-confidence callers across unrelated modules.
 */
export function isGenericIdentifier(symbolName: string): boolean {
  const leaf = symbolName.split('.').pop()?.trim() ?? symbolName.trim();
  if (leaf.length <= 2) {
    return true;
  }
  return GENERIC_IDENTIFIERS.has(leaf.toLowerCase());
}

/**
 * Extracts normalized domain tokens from a repository file path for cross-reference correlation.
 */
export function extractDomainFileTokens(filePath: string): string[] {
  const base = path.posix.basename(filePath);
  const stem = base.replace(/\.[^.]+$/, '');
  const tokens = new Set<string>();
  if (stem.length >= 4) {
    tokens.add(stem.toLowerCase());
  }
  const stripped = stem.replace(
    /(controller|controllers|repository|repositories|service|services|mapper|dto|dtos|api|handler|handlers|list|tests|spec)$/i,
    '',
  );
  if (stripped.length >= 4 && !GENERIC_IDENTIFIERS.has(stripped.toLowerCase())) {
    tokens.add(stripped.toLowerCase());
  }
  return Array.from(tokens);
}

/**
 * Filters syntax-level symbol matches to eliminate cross-module name collisions (e.g.
 * Status, ToDto, GetAllAsync) unless semantic targetPath, file imports, container symbols,
 * or non-generic domain specificity link the caller to the changed files.
 */
export function isCallerLinkedToChangedFiles(params: {
  caller: IndexedReferenceRecord;
  symbolName: string;
  symbolKind?: SymbolKind;
  containerName?: string | null;
  changedFileSet: Set<string>;
  directImportingFiles: Set<string>;
  changedDomainTokens: Set<string>;
  changedContainerSymbols: Set<string>;
  callerFileImports: IndexedImportRecord[];
  callerFileReferences: IndexedReferenceRecord[];
}): boolean {
  const { caller } = params;
  if (caller.targetFilePath) {
    return params.changedFileSet.has(caller.targetFilePath);
  }
  if (params.directImportingFiles.has(caller.sourceFilePath)) {
    return true;
  }

  // Qualified reference matching container symbol (e.g., ResignationMapper.ToDto)
  const qualifier = caller.symbolName.includes('.')
    ? caller.symbolName.split('.')[0]?.toLowerCase()
    : undefined;
  if (
    qualifier &&
    (params.changedContainerSymbols.has(qualifier) ||
      Array.from(params.changedDomainTokens).some((t) => qualifier.includes(t)))
  ) {
    return true;
  }

  const requiresCorroboration =
    isGenericIdentifier(params.symbolName) ||
    params.symbolKind === 'method' ||
    Boolean(params.containerName);

  if (!requiresCorroboration) {
    return true;
  }

  // Check if caller imports a namespace/module matching changed domain tokens or references a changed container/type
  const importsDomain = params.callerFileImports.some((imp) => {
    const srcLower = imp.importSource.toLowerCase();
    return Array.from(params.changedDomainTokens).some((token) =>
      srcLower.includes(token),
    );
  });
  if (importsDomain) {
    return true;
  }

  const referencesContainer = params.callerFileReferences.some((ref) => {
    const refLower = ref.symbolName.toLowerCase();
    const targetLower = ref.targetSymbol?.toLowerCase() ?? '';
    return (
      params.changedContainerSymbols.has(refLower) ||
      params.changedContainerSymbols.has(targetLower) ||
      Array.from(params.changedDomainTokens).some(
        (token) =>
          refLower.includes(token) ||
          (targetLower.length > 0 && targetLower.includes(token)),
      )
    );
  });
  if (referencesContainer) {
    return true;
  }

  const sourcePathLower = caller.sourceFilePath.toLowerCase();
  if (
    Array.from(params.changedDomainTokens).some((token) =>
      sourcePathLower.includes(token),
    )
  ) {
    return true;
  }

  return false;
}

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
