import { Body, Controller, Get, HttpStatus, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { AppError } from '../../infrastructure/errors/app.error';
import { ReviewJobRecord } from '../../infrastructure/jobs/jobs.types';
import { ReviewOrchestratorService } from './review-orchestrator.service';
import {
  PersistedPrReviewRecord,
  ReviewFeedbackRecord,
} from './review-workflow.types';

const feedbackSchema = z.object({
  findingId: z.string().min(1),
  action: z.enum(['accepted', 'rejected', 'corrected']),
  comment: z.string().optional(),
  reviewer: z.string().min(1).optional(),
});

const reviewOptionsSchema = z.object({
  includeImpactAnalysis: z.boolean().optional(),
  forceRecompute: z.boolean().optional(),
  maxAttempts: z.number().int().min(1).max(10).optional(),
  deterministicChecks: z
    .array(
      z.object({
        name: z.string().min(1),
        category: z.enum([
          'build',
          'typecheck',
          'lint',
          'test',
          'static_analysis',
        ]),
        passed: z.boolean(),
        summary: z.string().min(1),
        filePath: z.string().optional(),
        line: z.number().int().positive().optional(),
      }),
    )
    .optional(),
});

@Controller('reviews')
export class ReviewWorkflowController {
  constructor(private readonly orchestrator: ReviewOrchestratorService) {}

  @Post('enqueue/:prRevisionId')
  async enqueue(
    @Param('prRevisionId') prRevisionId: string,
    @Body() body: unknown,
  ): Promise<ReviewJobRecord> {
    const parsed = reviewOptionsSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new AppError(
        'Invalid review enqueue payload',
        'INVALID_PAYLOAD',
        HttpStatus.BAD_REQUEST,
        parsed.error.issues,
      );
    }
    return this.orchestrator.enqueueReview(prRevisionId, parsed.data);
  }

  @Post('execute/:prRevisionId')
  async executeNow(
    @Param('prRevisionId') prRevisionId: string,
    @Body() body: unknown,
  ): Promise<PersistedPrReviewRecord> {
    const parsed = reviewOptionsSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new AppError(
        'Invalid review execution payload',
        'INVALID_PAYLOAD',
        HttpStatus.BAD_REQUEST,
        parsed.error.issues,
      );
    }
    return this.orchestrator.executeReview(prRevisionId, parsed.data);
  }

  @Post('worker/process-next')
  async processNext(): Promise<{
    processed: boolean;
    job?: ReviewJobRecord;
    review?: PersistedPrReviewRecord;
  }> {
    return this.orchestrator.processNextJob('api-manual-worker');
  }

  @Get('jobs/:jobId')
  async getJob(@Param('jobId') jobId: string): Promise<ReviewJobRecord> {
    return this.orchestrator.getJobOrThrow(jobId);
  }

  @Get('pr-revisions/:prRevisionId')
  async getReview(
    @Param('prRevisionId') prRevisionId: string,
  ): Promise<PersistedPrReviewRecord> {
    return this.orchestrator.getReviewByPrRevisionOrThrow(prRevisionId);
  }

  @Get('repositories/:repositoryId')
  async listByRepository(
    @Param('repositoryId') repositoryId: string,
  ): Promise<PersistedPrReviewRecord[]> {
    return this.orchestrator.listReviewsForRepository(repositoryId);
  }

  @Post('pr-revisions/:prRevisionId/feedback')
  async submitFeedback(
    @Param('prRevisionId') prRevisionId: string,
    @Body() body: unknown,
  ): Promise<ReviewFeedbackRecord> {
    const parsed = feedbackSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        'Invalid review feedback payload',
        'INVALID_PAYLOAD',
        HttpStatus.BAD_REQUEST,
        parsed.error.issues,
      );
    }
    return this.orchestrator.submitFeedback({
      prRevisionId,
      ...parsed.data,
    });
  }

  @Get('pr-revisions/:prRevisionId/feedback')
  async listFeedback(
    @Param('prRevisionId') prRevisionId: string,
  ): Promise<ReviewFeedbackRecord[]> {
    return this.orchestrator.listFeedback(prRevisionId);
  }
}
