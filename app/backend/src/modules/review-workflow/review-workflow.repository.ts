import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { ContextQualityTier } from '../context-engine/context-engine.types';
import {
  ChangeSummary,
  DimensionAssessment,
  ReviewFinding,
  ReviewRecommendation,
} from '../decision-engine/decision-engine.types';
import { ImpactAnalysisReport } from '../impact-analysis/impact-analysis.types';
import {
  FeedbackAction,
  PartialFailureRecord,
  PersistedPrReviewRecord,
  ReviewFeedbackRecord,
  ReviewRunStatus,
} from './review-workflow.types';

interface PrReviewRow {
  id: string;
  review_job_id: string | null;
  pr_revision_id: string;
  repository_id: string;
  head_commit_sha: string;
  status: ReviewRunStatus;
  context_session_id: string | null;
  context_quality: ContextQualityTier;
  score: number | null;
  recommendation: ReviewRecommendation;
  blocker_override_applied: boolean;
  change_summary: ChangeSummary;
  impact_report: ImpactAnalysisReport | null;
  dimension_assessments: DimensionAssessment[];
  findings: ReviewFinding[];
  blockers: ReviewFinding[];
  limitations: string[];
  partial_failures: PartialFailureRecord[];
  ai_used: boolean;
  created_at: Date;
  updated_at: Date;
}

@Injectable()
export class ReviewWorkflowRepository {
  constructor(private readonly database: DatabaseService) {}

  async upsertReview(params: {
    reviewJobId?: string | null;
    prRevisionId: string;
    repositoryId: string;
    headCommitSha: string;
    status: ReviewRunStatus;
    contextSessionId: string | null;
    contextQuality: ContextQualityTier;
    score: number | null;
    recommendation: ReviewRecommendation;
    blockerOverrideApplied: boolean;
    changeSummary: ChangeSummary;
    impactReport: ImpactAnalysisReport | null;
    dimensionAssessments: DimensionAssessment[];
    findings: ReviewFinding[];
    blockers: ReviewFinding[];
    limitations: string[];
    partialFailures: PartialFailureRecord[];
    aiUsed: boolean;
  }): Promise<PersistedPrReviewRecord> {
    const res = await this.database.query<PrReviewRow>(
      `
      INSERT INTO pr_reviews (
        review_job_id, pr_revision_id, repository_id, head_commit_sha, status,
        context_session_id, context_quality, score, recommendation, blocker_override_applied,
        change_summary, impact_report, dimension_assessments, findings, blockers,
        limitations, partial_failures, ai_used
      )
      VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9, $10,
        $11::jsonb, $12::jsonb, $13::jsonb, $14::jsonb, $15::jsonb,
        $16::jsonb, $17::jsonb, $18
      )
      ON CONFLICT (pr_revision_id) DO UPDATE
        SET review_job_id = COALESCE(EXCLUDED.review_job_id, pr_reviews.review_job_id),
            status = EXCLUDED.status,
            context_session_id = EXCLUDED.context_session_id,
            context_quality = EXCLUDED.context_quality,
            score = EXCLUDED.score,
            recommendation = EXCLUDED.recommendation,
            blocker_override_applied = EXCLUDED.blocker_override_applied,
            change_summary = EXCLUDED.change_summary,
            impact_report = EXCLUDED.impact_report,
            dimension_assessments = EXCLUDED.dimension_assessments,
            findings = EXCLUDED.findings,
            blockers = EXCLUDED.blockers,
            limitations = EXCLUDED.limitations,
            partial_failures = EXCLUDED.partial_failures,
            ai_used = EXCLUDED.ai_used,
            updated_at = NOW()
      RETURNING *
      `,
      [
        params.reviewJobId ?? null,
        params.prRevisionId,
        params.repositoryId,
        params.headCommitSha,
        params.status,
        params.contextSessionId,
        params.contextQuality,
        params.score,
        params.recommendation,
        params.blockerOverrideApplied,
        JSON.stringify(params.changeSummary),
        params.impactReport ? JSON.stringify(params.impactReport) : null,
        JSON.stringify(params.dimensionAssessments),
        JSON.stringify(params.findings),
        JSON.stringify(params.blockers),
        JSON.stringify(params.limitations),
        JSON.stringify(params.partialFailures),
        params.aiUsed,
      ],
    );
    return this.mapReview(res.rows[0]);
  }

  async findByPrRevisionId(
    prRevisionId: string,
  ): Promise<PersistedPrReviewRecord | null> {
    const res = await this.database.query<PrReviewRow>(
      'SELECT * FROM pr_reviews WHERE pr_revision_id = $1',
      [prRevisionId],
    );
    return res.rows[0] ? this.mapReview(res.rows[0]) : null;
  }

  async listByRepository(
    repositoryId: string,
    limit = 50,
  ): Promise<PersistedPrReviewRecord[]> {
    const res = await this.database.query<PrReviewRow>(
      `
      SELECT * FROM pr_reviews
      WHERE repository_id = $1
      ORDER BY created_at DESC
      LIMIT $2
      `,
      [repositoryId, Math.min(Math.max(limit, 1), 200)],
    );
    return res.rows.map((r) => this.mapReview(r));
  }

  async upsertFeedback(params: {
    prRevisionId: string;
    repositoryId: string;
    findingId: string;
    action: FeedbackAction;
    comment?: string;
    reviewer?: string;
  }): Promise<ReviewFeedbackRecord> {
    const res = await this.database.query<{
      id: string;
      pr_revision_id: string;
      repository_id: string;
      finding_id: string;
      action: FeedbackAction;
      comment: string;
      reviewer: string;
      created_at: Date;
      updated_at: Date;
    }>(
      `
      INSERT INTO review_feedback (
        pr_revision_id, repository_id, finding_id, action, comment, reviewer
      )
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (pr_revision_id, finding_id) DO UPDATE
        SET action = EXCLUDED.action,
            comment = EXCLUDED.comment,
            reviewer = EXCLUDED.reviewer,
            updated_at = NOW()
      RETURNING *
      `,
      [
        params.prRevisionId,
        params.repositoryId,
        params.findingId,
        params.action,
        params.comment ?? '',
        params.reviewer ?? 'reviewer',
      ],
    );
    const row = res.rows[0];
    return {
      id: row.id,
      prRevisionId: row.pr_revision_id,
      repositoryId: row.repository_id,
      findingId: row.finding_id,
      action: row.action,
      comment: row.comment,
      reviewer: row.reviewer,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    };
  }

  async listFeedbackByRevision(
    prRevisionId: string,
  ): Promise<ReviewFeedbackRecord[]> {
    const res = await this.database.query<{
      id: string;
      pr_revision_id: string;
      repository_id: string;
      finding_id: string;
      action: FeedbackAction;
      comment: string;
      reviewer: string;
      created_at: Date;
      updated_at: Date;
    }>(
      `
      SELECT * FROM review_feedback
      WHERE pr_revision_id = $1
      ORDER BY updated_at DESC
      `,
      [prRevisionId],
    );
    return res.rows.map((row) => ({
      id: row.id,
      prRevisionId: row.pr_revision_id,
      repositoryId: row.repository_id,
      findingId: row.finding_id,
      action: row.action,
      comment: row.comment,
      reviewer: row.reviewer,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    }));
  }

  private mapReview(row: PrReviewRow): PersistedPrReviewRecord {
    return {
      id: row.id,
      reviewJobId: row.review_job_id,
      prRevisionId: row.pr_revision_id,
      repositoryId: row.repository_id,
      headCommitSha: row.head_commit_sha,
      status: row.status,
      contextSessionId: row.context_session_id,
      contextQuality: row.context_quality,
      score:
        row.score === null || row.score === undefined
          ? null
          : Number(row.score),
      recommendation: row.recommendation,
      blockerOverrideApplied: Boolean(row.blocker_override_applied),
      changeSummary: row.change_summary,
      impactReport: row.impact_report,
      dimensionAssessments: row.dimension_assessments ?? [],
      findings: row.findings ?? [],
      blockers: row.blockers ?? [],
      limitations: row.limitations ?? [],
      partialFailures: row.partial_failures ?? [],
      aiUsed: Boolean(row.ai_used),
      evaluationCoverage: row.change_summary?.evaluationCoverage,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    };
  }
}
