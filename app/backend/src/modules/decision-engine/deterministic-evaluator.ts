import { redactSecrets } from '../../infrastructure/security/secret-redactor';
import { isTestFilePath } from '../impact-analysis/impact-ranker';
import {
  DecisionEvaluationInput,
  ReviewFinding,
} from './decision-engine.types';

const SECRET_PATTERN =
  /(?:api[_-]?key|secret|password|token)\s*[:=]\s*['"][A-Za-z0-9_\-./+=]{8,}['"]|sk-[A-Za-z0-9]{16,}/i;
const EVAL_PATTERN = /\b(?:eval|Function)\s*\(/;
const EMPTY_CATCH_PATTERN = /catch\s*(?:\([^)]*\))?\s*\{\s*\}/;
const CONSOLE_LOG_PATTERN = /\bconsole\.log\s*\(/;
const TODO_PATTERN = /\b(?:TODO|FIXME)\b/;

/**
 * Runs deterministic checks and diff-based static rules against the prepared context bundle.
 * Does not fabricate build/test results and preserves Missing context != defect.
 */
export function runDeterministicEvaluation(
  input: DecisionEvaluationInput,
): ReviewFinding[] {
  const findings: ReviewFinding[] = [];
  const { contextBundle, impactReport, deterministicChecks = [] } = input;

  // 1. External deterministic tool checks (build, typecheck, lint, test, static analysis)
  for (const check of deterministicChecks) {
    if (!check.passed) {
      const isBuildOrTest =
        check.category === 'build' ||
        check.category === 'typecheck' ||
        check.category === 'test';
      findings.push({
        id: `det-check:${check.category}:${check.name}`,
        dimension:
          check.category === 'test' ? 'test_confidence' : 'technical_correctness',
        classification: 'confirmed_finding',
        severity: isBuildOrTest ? 'critical' : 'high',
        confidence: 'high',
        title: `Deterministic ${check.category} check failed: ${check.name}`,
        description: check.summary,
        whyItMatters:
          'Machine-verifiable build, typecheck, lint, or test failures indicate a confirmed defect.',
        evidence: [
          {
            sourceType: 'deterministic_check',
            checkName: check.name,
            filePath: check.filePath,
            startLine: check.line,
            explanation: `${check.name} (${check.category}) failed: ${check.summary}`,
          },
        ],
        origin: 'deterministic',
      });
    }
  }

  // 2. Diff added-line static pattern checks
  const diffItems = contextBundle.items.filter(
    (item) => item.sourceType === 'pr_diff' && item.filePath,
  );

  for (const diff of diffItems) {
    const filePath = diff.filePath!;
    const isTest = isTestFilePath(filePath);
    const addedLines = extractAddedLinesWithNumbers(diff.content);

    for (const entry of addedLines) {
      if (!isTest && SECRET_PATTERN.test(entry.text)) {
        findings.push({
          id: `det-secret:${filePath}:${entry.line}`,
          dimension: 'technical_correctness',
          classification: 'confirmed_finding',
          severity: 'critical',
          confidence: 'high',
          title: 'Potential hardcoded secret or credential in added code',
          description: `Added line ${entry.line} in ${filePath} matches a hardcoded credential or secret pattern.`,
          whyItMatters:
            'Committing secrets into source code exposes credentials in repository history and compromises security.',
          evidence: [
            {
              sourceType: 'pr_diff',
              filePath,
              startLine: entry.line,
              endLine: entry.line,
              snippet: redactSecrets(entry.text).redactedText.trim().slice(0, 120),
              explanation: `Hardcoded credential pattern detected at ${filePath}:${entry.line}`,
            },
          ],
          origin: 'deterministic',
        });
      }

      if (!isTest && EVAL_PATTERN.test(entry.text)) {
        findings.push({
          id: `det-eval:${filePath}:${entry.line}`,
          dimension: 'technical_correctness',
          classification: 'potential_concern',
          severity: 'high',
          confidence: 'medium',
          title: 'Dynamic code execution detected',
          description: `Added line ${entry.line} in ${filePath} uses eval() or new Function().`,
          whyItMatters:
            'Dynamic code evaluation introduces code-injection risk and degrades static analyzability.',
          evidence: [
            {
              sourceType: 'pr_diff',
              filePath,
              startLine: entry.line,
              endLine: entry.line,
              snippet: entry.text.trim().slice(0, 120),
              explanation: `Dynamic execution call at ${filePath}:${entry.line}`,
            },
          ],
          origin: 'deterministic',
        });
      }

      if (EMPTY_CATCH_PATTERN.test(entry.text)) {
        findings.push({
          id: `det-catch:${filePath}:${entry.line}`,
          dimension: 'logic_behavior',
          classification: 'potential_concern',
          severity: 'medium',
          confidence: 'high',
          title: 'Empty catch block swallows errors silently',
          description: `Added line ${entry.line} in ${filePath} contains an empty catch block.`,
          whyItMatters:
            'Swallowing exceptions hides failures and makes runtime debugging unreliable.',
          evidence: [
            {
              sourceType: 'pr_diff',
              filePath,
              startLine: entry.line,
              endLine: entry.line,
              snippet: entry.text.trim().slice(0, 120),
              explanation: `Empty catch block at ${filePath}:${entry.line}`,
            },
          ],
          origin: 'deterministic',
        });
      }

      if (!isTest && CONSOLE_LOG_PATTERN.test(entry.text)) {
        findings.push({
          id: `det-log:${filePath}:${entry.line}`,
          dimension: 'code_quality',
          classification: 'potential_concern',
          severity: 'low',
          confidence: 'high',
          title: 'Debug console.log statement left in production file',
          description: `Added line ${entry.line} in ${filePath} uses console.log instead of structured logging.`,
          whyItMatters:
            'Unstructured console output bypasses centralized logging configuration and log-level controls.',
          evidence: [
            {
              sourceType: 'pr_diff',
              filePath,
              startLine: entry.line,
              endLine: entry.line,
              snippet: entry.text.trim().slice(0, 120),
              explanation: `console.log call at ${filePath}:${entry.line}`,
            },
          ],
          origin: 'deterministic',
        });
      }

      if (TODO_PATTERN.test(entry.text)) {
        findings.push({
          id: `det-todo:${filePath}:${entry.line}`,
          dimension: 'code_quality',
          classification: 'potential_concern',
          severity: 'low',
          confidence: 'high',
          title: 'Unresolved TODO/FIXME marker introduced',
          description: `Added line ${entry.line} in ${filePath} introduces a TODO/FIXME comment.`,
          whyItMatters:
            'Deferred work markers should be tracked or resolved before merge.',
          evidence: [
            {
              sourceType: 'pr_diff',
              filePath,
              startLine: entry.line,
              endLine: entry.line,
              snippet: entry.text.trim().slice(0, 120),
              explanation: `TODO/FIXME marker at ${filePath}:${entry.line}`,
            },
          ],
          origin: 'deterministic',
        });
      }
    }
  }

  // 3. Test coverage / confidence check
  const changedProdFiles = diffItems
    .map((d) => d.filePath!)
    .filter((p) => !isTestFilePath(p));
  const hasRelatedTestsInContext = contextBundle.items.some(
    (i) => i.sourceType === 'related_test',
  );
  const hasImpactedTests = (impactReport?.impactedTests.length ?? 0) > 0;
  const hasTestCheck = deterministicChecks.some((c) => c.category === 'test');

  if (
    changedProdFiles.length > 0 &&
    !hasRelatedTestsInContext &&
    !hasImpactedTests &&
    !hasTestCheck
  ) {
    findings.push({
      id: `det-tests-missing:${contextBundle.headCommitSha}`,
      dimension: 'test_confidence',
      classification: 'potential_concern',
      severity: 'medium',
      confidence: 'medium',
      title: 'No matching test coverage discovered for changed production files',
      description: `Changed production files (${changedProdFiles.join(', ')}) have no matching test files in the prepared context or deterministic test run.`,
      whyItMatters:
        'Without automated test evidence, behavioral regressions in modified code paths cannot be verified.',
      evidence: changedProdFiles.map((filePath) => ({
        sourceType: 'changed_file',
        filePath,
        explanation: `No matching test file or test execution result found for ${filePath}`,
      })),
      origin: 'deterministic',
    });
  }

  // 4. Business requirement compliance (Missing context != defect)
  const hasLinkedRequirement = contextBundle.contextQuality === 'rich';
  if (!hasLinkedRequirement) {
    findings.push({
      id: `not-verifiable:business-compliance:${contextBundle.headCommitSha}`,
      dimension: 'business_compliance',
      classification: 'not_verifiable',
      severity: 'info',
      confidence: 'high',
      title: 'Business requirement compliance is not independently verifiable',
      description:
        'No linked work item, acceptance criteria, or external business specification was available in the prepared context.',
      whyItMatters:
        'Missing business requirements are reported as an evaluation limitation rather than penalized as a code defect.',
      evidence: [
        {
          sourceType: 'context_limitation',
          explanation: contextBundle.limitations.join(' '),
        },
      ],
      origin: 'deterministic',
    });
  }

  return findings;
}

function extractAddedLinesWithNumbers(
  patchText: string,
): Array<{ line: number; text: string }> {
  const results: Array<{ line: number; text: string }> = [];
  let currentNewLine = 0;

  for (const rawLine of patchText.split(/\r?\n/)) {
    const hunkMatch = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(rawLine);
    if (hunkMatch) {
      currentNewLine = Number(hunkMatch[1]);
      continue;
    }
    if (rawLine.startsWith('+++') || rawLine.startsWith('---')) {
      continue;
    }
    if (rawLine.startsWith('+')) {
      results.push({ line: Math.max(currentNewLine, 1), text: rawLine.slice(1) });
      currentNewLine += 1;
    } else if (rawLine.startsWith(' ')) {
      currentNewLine += 1;
    }
  }

  return results;
}
