import { HttpStatus, Injectable } from '@nestjs/common';
import { AppError } from '../../infrastructure/errors/app.error';
import { JobsRepository } from '../../infrastructure/jobs/jobs.repository';
import { ReviewJobError, ReviewJobRecord } from '../../infrastructure/jobs/jobs.types';
import { ContextEngineService } from '../context-engine/context-engine.service';
import { DeterministicCheckInput } from '../decision-engine/decision-engine.types';
import { DecisionEngineService } from '../decision-engine/decision-engine.service';
import { FeedbackLearningService } from '../feedback-learning/feedback-learning.service';
import { ImpactAnalysisReport } from '../impact-analysis/impact-analysis.types';
import { ImpactAnalysisService } from '../impact-analysis/impact-analysis.service';
import { PrIntegrationRepository } from '../pr-integration/pr-integration.repository';
import { RepositoryKnowledgeService } from '../repository-intelligence/knowledge/repository-knowledge.service';
import { ReviewWorkflowRepository } from './review-workflow.repository';
import {
  ExecuteReviewOptions,
  FeedbackAction,
  PartialFailureRecord,
  PersistedPrReviewRecord,
  ReviewFeedbackRecord,
} from './review-workflow.types';

const GRACEFUL_JOB_FAILURE_MESSAGE =
  "We couldn't complete the PR review right now. Our system has recorded the issue, and we're looking into it. Please try again later.";

@Injectable()
export class ReviewOrchestratorService {
  constructor(
    private readonly prRepo: PrIntegrationRepository,
    private readonly knowledge: RepositoryKnowledgeService,
    private readonly contextEngine: ContextEngineService,
    private readonly impactAnalysis: ImpactAnalysisService,
    private readonly decisionEngine: DecisionEngineService,
    private readonly jobsRepo: JobsRepository,
    private readonly reviewRepo: ReviewWorkflowRepository,
    private readonly feedbackLearning: FeedbackLearningService,
  ) {}

  /**
   * Enqueues a durable PostgreSQL-backed review job for a PR revision.
   */
  async enqueueReview(
    prRevisionId: string,
    options?: ExecuteReviewOptions & { maxAttempts?: number },
  ): Promise<ReviewJobRecord> {
    const revision = await this.prRepo.findRevisionById(prRevisionId);
    if (!revision) {
      throw new AppError(
        `PR revision not found: ${prRevisionId}`,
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

    return this.jobsRepo.enqueueReviewJob({
      prRevisionId: revision.id,
      repositoryId: pullRequest.repositoryId,
      headCommitSha: revision.headCommitSha,
      maxAttempts: options?.maxAttempts ?? 3,
      payload: {
        deterministicChecks: options?.deterministicChecks ?? [],
        includeImpactAnalysis: options?.includeImpactAnalysis ?? true,
        forceRecompute: options?.forceRecompute ?? false,
      },
    });
  }

  /**
   * Orchestrates all four engines end-to-end for a PR revision and persists the review result.
   * Handles optional-stage partial failures gracefully without discarding the review.
   */
  async executeReview(
    prRevisionId: string,
    options?: ExecuteReviewOptions,
    reviewJobId?: string | null,
  ): Promise<PersistedPrReviewRecord> {
    const revision = await this.prRepo.findRevisionById(prRevisionId);
    if (!revision) {
      throw new AppError(
        `PR revision not found: ${prRevisionId}`,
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

    // 1. Repository Intelligence incremental update for the PR head commit
    await this.knowledge.indexRevision(
      pullRequest.repositoryId,
      revision.headCommitSha,
    );

    // 2. Context Engine assembly (commit-specific session + cache + batching; explicit/rerun freshness check)
    const existingReview = await this.reviewRepo.findByPrRevisionId(revision.id);
    const shouldForceRecompute =
      options?.forceRecompute ?? Boolean(existingReview);
    const contextBundle =
      await this.contextEngine.prepareContextForPrRevision(revision.id, {
        forceRecompute: shouldForceRecompute,
      });

    // 3. Impact Analysis (partial-failure tolerant)
    const partialFailures: PartialFailureRecord[] = [];
    let impactReport: ImpactAnalysisReport | undefined;

    if (options?.includeImpactAnalysis ?? true) {
      try {
        impactReport = await this.impactAnalysis.analyzePrRevision(revision.id);
      } catch (err) {
        partialFailures.push({
          stage: 'impact_analysis',
          code: err instanceof AppError ? err.code : 'IMPACT_ANALYSIS_ERROR',
          message:
            err instanceof Error ? err.message : 'Impact analysis failed',
          occurredAt: new Date().toISOString(),
        });
      }
    }

    // 4. Decision Engine evaluation
    const decision = await this.decisionEngine.evaluate({
      contextBundle,
      impactReport,
      baseCommitSha: revision.baseCommitSha,
      deterministicChecks: options?.deterministicChecks,
    });

    partialFailures.push(...decision.partialFailures);

    const limitations = [...decision.limitations];
    if (partialFailures.some((pf) => pf.stage === 'impact_analysis')) {
      limitations.push(
        'Impact Analysis failed partially and was omitted from this review run.',
      );
    }

    const status = partialFailures.length > 0 ? 'partial' : 'completed';

    // 5. Persist complete review and record decision outcome in Context History
    const persisted = await this.reviewRepo.upsertReview({
      reviewJobId: reviewJobId ?? null,
      prRevisionId: revision.id,
      repositoryId: pullRequest.repositoryId,
      headCommitSha: revision.headCommitSha,
      status,
      contextSessionId: contextBundle.sessionId,
      contextQuality: decision.contextQuality,
      score: decision.score,
      recommendation: decision.recommendation,
      blockerOverrideApplied: decision.blockerOverrideApplied,
      changeSummary: decision.changeSummary,
      impactReport: impactReport ?? null,
      dimensionAssessments: decision.dimensionAssessments,
      findings: decision.findings,
      blockers: decision.blockers,
      limitations,
      partialFailures,
      aiUsed: decision.aiUsed,
    });

    await this.contextEngine.recordHistoryEntry({
      repositoryId: pullRequest.repositoryId,
      pullRequestId: pullRequest.id,
      commitSha: revision.headCommitSha,
      summary: `Completed PR #${pullRequest.externalPrNumber} review (${decision.recommendation}, ${decision.score !== null ? `score ${decision.score}/100` : 'not scored'}, ${decision.findings.length} findings).`,
      metadata: {
        reviewId: persisted.id,
        prRevisionId: revision.id,
        recommendation: decision.recommendation,
        score: decision.score,
        scoreStatus: decision.scoreSummary?.scoreStatus ?? (decision.score !== null ? 'scored' : 'not_scored'),
      },
    });

    return persisted;
  }

  /**
   * Claims and processes the next queued review job with retryable vs. permanent error handling.
   */
  async processNextJob(
    workerId = 'worker-default',
    retryDelayMs = 1000,
  ): Promise<{
    processed: boolean;
    job?: ReviewJobRecord;
    review?: PersistedPrReviewRecord;
  }> {
    const job = await this.jobsRepo.claimNextJob(workerId);
    if (!job) {
      return { processed: false };
    }

    try {
      const payload = job.payload as {
        deterministicChecks?: DeterministicCheckInput[];
        includeImpactAnalysis?: boolean;
        forceRecompute?: boolean;
      };
      const review = await this.executeReview(
        job.prRevisionId,
        {
          deterministicChecks: payload.deterministicChecks,
          includeImpactAnalysis: payload.includeImpactAnalysis,
          forceRecompute: payload.forceRecompute,
        },
        job.id,
      );
      const completedJob = await this.jobsRepo.completeJob(job.id);
      return { processed: true, job: completedJob, review };
    } catch (err) {
      const jobError = this.classifyJobError(err);
      const updatedJob = await this.jobsRepo.failJob(
        job.id,
        jobError,
        retryDelayMs,
      );
      return { processed: true, job: updatedJob };
    }
  }

  async getJobOrThrow(jobId: string): Promise<ReviewJobRecord> {
    const job = await this.jobsRepo.findJobById(jobId);
    if (!job) {
      throw new AppError(
        `Review job not found: ${jobId}`,
        'REVIEW_JOB_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }
    return job;
  }

  async getReviewByPrRevisionOrThrow(
    prRevisionId: string,
  ): Promise<PersistedPrReviewRecord> {
    const review = await this.reviewRepo.findByPrRevisionId(prRevisionId);
    if (!review) {
      throw new AppError(
        `PR review not found for revision: ${prRevisionId}`,
        'PR_REVIEW_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }
    return review;
  }

  async listReviewsForRepository(
    repositoryId: string,
  ): Promise<PersistedPrReviewRecord[]> {
    return this.reviewRepo.listByRepository(repositoryId);
  }

  async submitFeedback(params: {
    prRevisionId: string;
    findingId: string;
    action: FeedbackAction;
    comment?: string;
    reviewer?: string;
  }): Promise<ReviewFeedbackRecord> {
    return this.feedbackLearning.recordFeedback(params);
  }

  async listFeedback(prRevisionId: string): Promise<ReviewFeedbackRecord[]> {
    return this.feedbackLearning.listFeedbackForRevision(prRevisionId);
  }

  private classifyJobError(err: unknown): ReviewJobError {
    if (err instanceof AppError) {
      const retryable = err.statusCode >= 500;
      return {
        code: err.code,
        message: err.message,
        userMessage: GRACEFUL_JOB_FAILURE_MESSAGE,
        retryable,
        failedAt: new Date().toISOString(),
      };
    }

    return {
      code: 'REVIEW_EXECUTION_ERROR',
      message: err instanceof Error ? err.message : 'Unknown error',
      userMessage: GRACEFUL_JOB_FAILURE_MESSAGE,
      retryable: true,
      failedAt: new Date().toISOString(),
    };
  }
}
