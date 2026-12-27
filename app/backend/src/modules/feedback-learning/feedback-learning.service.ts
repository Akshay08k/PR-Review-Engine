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

/**
 * Extracts a stable rule key from a finding identifier (e.g. "det-log:src/a.ts:10" -> "det-log").
 */
export function extractRuleKey(findingId: string): string {
  const parts = findingId.split(':');
  if (parts[0] === 'det-check' && parts[1]) {
    return `${parts[0]}:${parts[1]}`;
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
    const ruleKey = extractRuleKey(params.findingId);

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
      if (
        !isProtected &&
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
