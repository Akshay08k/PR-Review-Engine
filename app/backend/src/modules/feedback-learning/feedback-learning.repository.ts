import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { FeedbackAction } from '../review-workflow/review-workflow.types';
import {
  CalibrationAction,
  CalibrationRuleRecord,
  EnrichedReviewFeedbackRecord,
} from './feedback-learning.types';

interface FeedbackRow {
  id: string;
  pr_revision_id: string;
  repository_id: string;
  finding_id: string;
  rule_key: string | null;
  dimension: string | null;
  severity: string | null;
  classification: string | null;
  action: FeedbackAction;
  comment: string;
  reviewer: string;
  created_at: Date;
  updated_at: Date;
}

interface CalibrationRow {
  id: string;
  repository_id: string;
  rule_key: string;
  action: CalibrationAction;
  reason: string;
  source_metrics: Record<string, unknown>;
  enabled: boolean;
  created_at: Date;
  updated_at: Date;
}

@Injectable()
export class FeedbackLearningRepository {
  constructor(private readonly database: DatabaseService) {}

  async upsertFeedback(params: {
    prRevisionId: string;
    repositoryId: string;
    findingId: string;
    ruleKey: string | null;
    dimension: string | null;
    severity: string | null;
    classification: string | null;
    action: FeedbackAction;
    comment?: string;
    reviewer?: string;
  }): Promise<EnrichedReviewFeedbackRecord> {
    const res = await this.database.query<FeedbackRow>(
      `
      INSERT INTO review_feedback (
        pr_revision_id, repository_id, finding_id,
        rule_key, dimension, severity, classification,
        action, comment, reviewer
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      ON CONFLICT (pr_revision_id, finding_id) DO UPDATE
        SET rule_key = COALESCE(EXCLUDED.rule_key, review_feedback.rule_key),
            dimension = COALESCE(EXCLUDED.dimension, review_feedback.dimension),
            severity = COALESCE(EXCLUDED.severity, review_feedback.severity),
            classification = COALESCE(EXCLUDED.classification, review_feedback.classification),
            action = EXCLUDED.action,
            comment = EXCLUDED.comment,
            reviewer = EXCLUDED.reviewer,
            updated_at = NOW()
      RETURNING *
      `,
      [
        params.prRevisionId,
        params.repositoryId,
        params.findingId,
        params.ruleKey,
        params.dimension,
        params.severity,
        params.classification,
        params.action,
        params.comment ?? '',
        params.reviewer ?? 'reviewer',
      ],
    );
    return this.mapFeedback(res.rows[0]);
  }

  async findFindingMetadataForRevision(
    prRevisionId: string,
    findingId: string,
  ): Promise<{
    dimension?: string;
    severity?: string;
    classification?: string;
    focusArea?: string;
    title?: string;
  } | null> {
    const res = await this.database.query<{
      findings: Array<{
        id: string;
        dimension?: string;
        severity?: string;
        classification?: string;
        focusArea?: string;
        title?: string;
      }>;
    }>('SELECT findings FROM pr_reviews WHERE pr_revision_id = $1', [
      prRevisionId,
    ]);
    const findings = res.rows[0]?.findings ?? [];
    const match = findings.find((f) => f.id === findingId);
    return match ?? null;
  }

  async listFeedbackByRevision(
    prRevisionId: string,
  ): Promise<EnrichedReviewFeedbackRecord[]> {
    const res = await this.database.query<FeedbackRow>(
      'SELECT * FROM review_feedback WHERE pr_revision_id = $1 ORDER BY updated_at DESC',
      [prRevisionId],
    );
    return res.rows.map((r) => this.mapFeedback(r));
  }

  async listFeedbackByRepository(
    repositoryId: string,
  ): Promise<EnrichedReviewFeedbackRecord[]> {
    const res = await this.database.query<FeedbackRow>(
      'SELECT * FROM review_feedback WHERE repository_id = $1 ORDER BY updated_at DESC',
      [repositoryId],
    );
    return res.rows.map((r) => this.mapFeedback(r));
  }

  async countReviewsForRepository(repositoryId: string): Promise<number> {
    const res = await this.database.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM pr_reviews WHERE repository_id = $1',
      [repositoryId],
    );
    return Number(res.rows[0]?.count ?? 0);
  }

  async upsertCalibrationRule(params: {
    repositoryId: string;
    ruleKey: string;
    action: CalibrationAction;
    reason: string;
    sourceMetrics?: Record<string, unknown>;
    enabled?: boolean;
  }): Promise<CalibrationRuleRecord> {
    const res = await this.database.query<CalibrationRow>(
      `
      INSERT INTO repository_calibration_rules (
        repository_id, rule_key, action, reason, source_metrics, enabled
      )
      VALUES ($1, $2, $3, $4, $5::jsonb, $6)
      ON CONFLICT (repository_id, rule_key) DO UPDATE
        SET action = EXCLUDED.action,
            reason = EXCLUDED.reason,
            source_metrics = EXCLUDED.source_metrics,
            enabled = EXCLUDED.enabled,
            updated_at = NOW()
      RETURNING *
      `,
      [
        params.repositoryId,
        params.ruleKey,
        params.action,
        params.reason,
        JSON.stringify(params.sourceMetrics ?? {}),
        params.enabled ?? true,
      ],
    );
    return this.mapCalibration(res.rows[0]);
  }

  async listCalibrationRules(
    repositoryId: string,
    onlyEnabled = false,
  ): Promise<CalibrationRuleRecord[]> {
    const res = await this.database.query<CalibrationRow>(
      `
      SELECT * FROM repository_calibration_rules
      WHERE repository_id = $1
        ${onlyEnabled ? 'AND enabled = TRUE' : ''}
      ORDER BY updated_at DESC
      `,
      [repositoryId],
    );
    return res.rows.map((r) => this.mapCalibration(r));
  }

  async setCalibrationEnabled(
    ruleId: string,
    enabled: boolean,
  ): Promise<CalibrationRuleRecord | null> {
    const res = await this.database.query<CalibrationRow>(
      `
      UPDATE repository_calibration_rules
      SET enabled = $2, updated_at = NOW()
      WHERE id = $1
      RETURNING *
      `,
      [ruleId, enabled],
    );
    return res.rows[0] ? this.mapCalibration(res.rows[0]) : null;
  }

  private mapFeedback(row: FeedbackRow): EnrichedReviewFeedbackRecord {
    return {
      id: row.id,
      prRevisionId: row.pr_revision_id,
      repositoryId: row.repository_id,
      findingId: row.finding_id,
      ruleKey: row.rule_key,
      dimension: row.dimension,
      severity: row.severity,
      classification: row.classification,
      action: row.action,
      comment: row.comment,
      reviewer: row.reviewer,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    };
  }

  private mapCalibration(row: CalibrationRow): CalibrationRuleRecord {
    return {
      id: row.id,
      repositoryId: row.repository_id,
      ruleKey: row.rule_key,
      action: row.action,
      reason: row.reason,
      sourceMetrics: row.source_metrics ?? {},
      enabled: Boolean(row.enabled),
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    };
  }
}
