import { HttpStatus, Injectable } from '@nestjs/common';
import { AppError } from '../../infrastructure/errors/app.error';
import { ContextEngineService } from '../context-engine/context-engine.service';
import { PrIntegrationRepository } from '../pr-integration/pr-integration.repository';
import { FeedbackAction } from '../review-workflow/review-workflow.types';
import { FeedbackLearningRepository } from './feedback-learning.repository';
import {
  CalibrationAction,
  CalibrationRecommendation,
  CalibrationRuleRecord,
  EnrichedReviewFeedbackRecord,
  FeedbackRuleStats,
  RepositoryFeedbackReport,
} from './feedback-learning.types';

const PROTECTED_RULE_PREFIXES = ['det-secret', 'det-check'];

export interface RuleKeyMetadata {
  focusArea?: string | null;
  dimension?: string | null;
  title?: string | null;
  passName?: string | null;
}

const TEST_MODIFIER =
  '(?:matching|automated|unit|integration|regression|e2e|functional|sufficient|any|adequate|associated|corresponding|related|new|existing|meaningful)\\s+';

export const MISSING_TEST_PATTERN = new RegExp(
  `\\b(?:missing|no|lack(?:s|ing)?|without|absent|insufficient)\\s+(?:${TEST_MODIFIER}){0,4}tests?(?:\\s+coverage)?\\b|\\b(?:untested|test\\s+gap|missing\\s+test\\s+coverage)\\b`,
  'i',
);

const AI_CATEGORY_MATCHERS: Array<{ category: string; pattern: RegExp }> = [
  {
    category: 'missing_tests',
    pattern: MISSING_TEST_PATTERN,
  },
  {
    category: 'authorization',
    pattern:
      /\b(auth|authoriz|permission|role|tenant|access\s+control|privilege|forbidden|unauthenticated|ownership)\b/i,
  },
  {
    category: 'null_safety',
    pattern:
      /\b(null|undefined|nullref|nullpointer|missing\s+check|guard|optional)\b/i,
  },
  {
    category: 'concurrency_ordering',
    pattern:
      /\b(race|concurren|deadlock|async|await|order|firstordefault|latest|sorting)\b/i,
  },
  {
    category: 'data_integrity',
    pattern:
      /\b(transaction|integrity|duplicate|stale|cache|corrupt|validation|sanitiz)\b/i,
  },
  {
    category: 'contract_compatibility',
    pattern:
      /\b(contract|dto|schema|endpoint|route|signature|payload|caller|breaking)\b/i,
  },
  {
    category: 'error_handling',
    pattern: /\b(exception|catch|timeout|retry|error\s+handling|fallback)\b/i,
  },
  {
    category: 'security',
    pattern: /\b(secret|credential|password|token|injection|xss|csrf|sql)\b/i,
  },
];

const TOPIC_STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'into',
  'when',
  'that',
  'this',
  'missing',
  'potential',
  'without',
  'issue',
  'check',
  'in',
  'on',
  'of',
  'to',
]);

export function classifyAiFindingCategory(meta?: RuleKeyMetadata): string {
  const title = meta?.title?.trim() ?? '';
  if (title) {
    for (const matcher of AI_CATEGORY_MATCHERS) {
      if (matcher.pattern.test(title)) {
        return matcher.category;
      }
    }
    const topicTokens = title
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3 && !TOPIC_STOP_WORDS.has(t))
      .slice(0, 3);
    if (topicTokens.length > 0) {
      return topicTokens.join('_').slice(0, 40);
    }
  }
  return meta?.focusArea?.trim() || meta?.dimension?.trim() || 'general';
}

/**
 * Extracts a granular, stable rule key from a finding identifier and optional finding metadata.
 * Deterministic rules preserve prefix identity (e.g. "det-log:src/a.ts:10" -> "det-log").
 * AI findings are scoped to pass + focusArea + finding category so rejecting one AI finding
 * never suppresses unrelated AI findings repository-wide.
 */
export function extractRuleKey(
  findingId: string,
  meta?: RuleKeyMetadata,
): string {
  const parts = findingId.split(':');
  if (parts[0] === 'det-check' && parts[1]) {
    return `${parts[0]}:${parts[1]}`;
  }
  if (parts[0] === 'ai') {
    const hasPassSegment =
      parts.length >= 6 && /^w\d+$/.test(parts[3] ?? '');
    const rawPass = hasPassSegment
      ? parts[2]
      : parts[2] && !/^\d+$/.test(parts[2])
        ? parts[2]
        : 'general';
    const passName = (meta?.passName?.trim() || rawPass || 'general').replace(
      /[^a-zA-Z0-9_-]/g,
      '_',
    );
    const focus = (
      meta?.focusArea?.trim() ||
      meta?.dimension?.trim() ||
      'general'
    ).replace(/[^a-zA-Z0-9_-]/g, '_');
    const findingType = classifyAiFindingCategory(meta).replace(
      /[^a-zA-Z0-9_-]/g,
      '_',
    );
    return `ai:${passName}:${focus}:${findingType}`;
  }
  return parts[0] || findingId;
}

@Injectable()
export class FeedbackLearningService {
  constructor(
    private readonly repo: FeedbackLearningRepository,
    private readonly prRepo: PrIntegrationRepository,
    private readonly contextEngine: ContextEngineService,
  ) {}

  async recordFeedback(params: {
    prRevisionId: string;
    findingId: string;
    action: FeedbackAction;
    comment?: string;
    reviewer?: string;
  }): Promise<EnrichedReviewFeedbackRecord> {
    const revision = await this.prRepo.findRevisionById(params.prRevisionId);
    if (!revision) {
      throw new AppError(
        `PR revision not found: ${params.prRevisionId}`,
        'PR_REVISION_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }

    const pullRequest = await this.prRepo.findPullRequestById(
      revision.pullRequestId,
    );
    if (!pullRequest) {
      throw new AppError(
        `Pull request not found: ${revision.pullRequestId}`,
        'PULL_REQUEST_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }

    const meta = await this.repo.findFindingMetadataForRevision(
      revision.id,
      params.findingId,
    );
    const ruleKey = extractRuleKey(params.findingId, meta ?? undefined);

    const saved = await this.repo.upsertFeedback({
      prRevisionId: revision.id,
      repositoryId: pullRequest.repositoryId,
      findingId: params.findingId,
      ruleKey,
      dimension: meta?.dimension ?? null,
      severity: meta?.severity ?? null,
      classification: meta?.classification ?? null,
      action: params.action,
      comment: params.comment,
      reviewer: params.reviewer,
    });

    await this.contextEngine.recordHistoryEntry({
      repositoryId: pullRequest.repositoryId,
      pullRequestId: pullRequest.id,
      commitSha: revision.headCommitSha,
      summary: `Reviewer ${saved.reviewer} marked finding ${ruleKey} as ${saved.action}${saved.comment ? `: ${saved.comment}` : '.'}`,
      metadata: {
        feedbackId: saved.id,
        findingId: saved.findingId,
        ruleKey,
        action: saved.action,
      },
    });

    return saved;
  }

  async listFeedbackForRevision(
    prRevisionId: string,
  ): Promise<EnrichedReviewFeedbackRecord[]> {
    return this.repo.listFeedbackByRevision(prRevisionId);
  }

  /**
   * Analyzes historical review feedback for a repository and generates
   * controlled calibration recommendations for noisy non-critical rules.
   */
  async analyzeRepositoryFeedback(
    repositoryId: string,
    options?: { minSamples?: number; rejectionThreshold?: number },
  ): Promise<RepositoryFeedbackReport> {
    const minSamples = Math.max(1, options?.minSamples ?? 3);
    const rejectionThreshold = Math.min(
      Math.max(options?.rejectionThreshold ?? 0.6, 0.1),
      1,
    );

    const [totalReviews, allFeedback, activeCalibrations] = await Promise.all([
      this.repo.countReviewsForRepository(repositoryId),
      this.repo.listFeedbackByRepository(repositoryId),
      this.repo.listCalibrationRules(repositoryId, true),
    ]);

    const byRuleMap = new Map<
      string,
      {
        dimension: string | null;
        accepted: number;
        rejected: number;
        corrected: number;
        comments: string[];
      }
    >();

    let totalAccepted = 0;
    let totalRejected = 0;

    for (const item of allFeedback) {
      const ruleKey = item.ruleKey ?? extractRuleKey(item.findingId);
      const bucket = byRuleMap.get(ruleKey) ?? {
        dimension: item.dimension,
        accepted: 0,
        rejected: 0,
        corrected: 0,
        comments: [],
      };

      if (item.action === 'accepted') {
        bucket.accepted += 1;
        totalAccepted += 1;
      } else if (item.action === 'rejected') {
        bucket.rejected += 1;
        totalRejected += 1;
      } else {
        bucket.corrected += 1;
      }

      if (item.comment && bucket.comments.length < 5) {
        bucket.comments.push(item.comment);
      }

      byRuleMap.set(ruleKey, bucket);
    }

    const byRule: FeedbackRuleStats[] = [];
    const noisyRules: CalibrationRecommendation[] = [];

    for (const [ruleKey, stats] of byRuleMap.entries()) {
      const totalCount = stats.accepted + stats.rejected + stats.corrected;
      const rejectionRate =
        totalCount > 0 ? Number((stats.rejected / totalCount).toFixed(2)) : 0;

      byRule.push({
        ruleKey,
        dimension: stats.dimension,
        totalCount,
        acceptedCount: stats.accepted,
        rejectedCount: stats.rejected,
        correctedCount: stats.corrected,
        rejectionRate,
        latestComments: stats.comments,
      });

      const isProtected = PROTECTED_RULE_PREFIXES.some((prefix) =>
        ruleKey.startsWith(prefix),
      );
      const isLegacyCoarseAi = ruleKey === 'ai';
      if (
        !isProtected &&
        !isLegacyCoarseAi &&
        totalCount >= minSamples &&
        rejectionRate >= rejectionThreshold
      ) {
        const recommendedAction: CalibrationAction =
          rejectionRate >= 0.8 ? 'suppress' : 'downgrade_severity';
        noisyRules.push({
          ruleKey,
          recommendedAction,
          rejectionRate,
          sampleCount: totalCount,
          rationale: `Rule "${ruleKey}" was rejected in ${stats.rejected}/${totalCount} (${Math.round(rejectionRate * 100)}%) reviewed findings.`,
        });
      }
    }

    byRule.sort((a, b) => b.totalCount - a.totalCount);
    const totalFeedback = allFeedback.length;

    return {
      repositoryId,
      totalReviews,
      totalFeedback,
      acceptanceRate:
        totalFeedback > 0
          ? Number((totalAccepted / totalFeedback).toFixed(2))
          : 0,
      rejectionRate:
        totalFeedback > 0
          ? Number((totalRejected / totalFeedback).toFixed(2))
          : 0,
      byRule,
      noisyRules,
      activeCalibrations,
    };
  }

  async applyCalibrationRule(params: {
    repositoryId: string;
    ruleKey: string;
    action: CalibrationAction;
    reason: string;
    sourceMetrics?: Record<string, unknown>;
  }): Promise<CalibrationRuleRecord> {
    const isProtected = PROTECTED_RULE_PREFIXES.some((prefix) =>
      params.ruleKey.startsWith(prefix),
    );
    if (isProtected) {
      throw new AppError(
        `Protected safety rule "${params.ruleKey}" cannot be suppressed or downgraded by calibration.`,
        'PROTECTED_RULE_CALIBRATION',
        HttpStatus.BAD_REQUEST,
      );
    }

    return this.repo.upsertCalibrationRule({
      repositoryId: params.repositoryId,
      ruleKey: params.ruleKey,
      action: params.action,
      reason: params.reason,
      sourceMetrics: params.sourceMetrics,
      enabled: true,
    });
  }

  async applyRecommendedCalibrations(
    repositoryId: string,
    options?: { minSamples?: number; rejectionThreshold?: number },
  ): Promise<CalibrationRuleRecord[]> {
    const report = await this.analyzeRepositoryFeedback(repositoryId, options);
    const applied: CalibrationRuleRecord[] = [];
    for (const rec of report.noisyRules) {
      const rule = await this.applyCalibrationRule({
        repositoryId,
        ruleKey: rec.ruleKey,
        action: rec.recommendedAction,
        reason: rec.rationale,
        sourceMetrics: {
          rejectionRate: rec.rejectionRate,
          sampleCount: rec.sampleCount,
        },
      });
      applied.push(rule);
    }
    return applied;
  }

  async listActiveCalibrations(
    repositoryId: string,
  ): Promise<CalibrationRuleRecord[]> {
    return this.repo.listCalibrationRules(repositoryId, true);
  }

  /**
   * Returns concise summaries of recent historical reviewer feedback for a repository
   * so downstream AI reasoning passes understand team conventions and past rejections.
   */
  async listRecentFeedbackNotes(
    repositoryId: string,
    limit = 8,
  ): Promise<string[]> {
    const items = await this.repo.listFeedbackByRepository(repositoryId);
    return items
      .filter((f) => Boolean(f.comment?.trim()) || f.action === 'rejected')
      .slice(0, limit)
      .map(
        (f) =>
          `[${f.action} ${f.ruleKey ?? extractRuleKey(f.findingId)}]${f.comment?.trim() ? ` ${f.comment.trim()}` : ''}`,
      );
  }

  async listAllCalibrations(
    repositoryId: string,
  ): Promise<CalibrationRuleRecord[]> {
    return this.repo.listCalibrationRules(repositoryId, false);
  }

  async toggleCalibration(
    ruleId: string,
    enabled: boolean,
  ): Promise<CalibrationRuleRecord> {
    const updated = await this.repo.setCalibrationEnabled(ruleId, enabled);
    if (!updated) {
      throw new AppError(
        `Calibration rule not found: ${ruleId}`,
        'CALIBRATION_RULE_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }
    return updated;
  }
}
