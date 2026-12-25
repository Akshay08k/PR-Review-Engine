import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { AppError } from '../../infrastructure/errors/app.error';
import { FeedbackLearningService } from './feedback-learning.service';
import {
  CalibrationRuleRecord,
  RepositoryFeedbackReport,
} from './feedback-learning.types';

const calibrateSchema = z.union([
  z.object({
    autoApplyRecommended: z.literal(true),
    minSamples: z.number().int().positive().optional(),
    rejectionThreshold: z.number().min(0.1).max(1).optional(),
  }),
  z.object({
    ruleKey: z.string().min(1),
    action: z.enum(['suppress', 'downgrade_severity']),
    reason: z.string().min(1),
  }),
]);

const toggleSchema = z.object({
  enabled: z.boolean(),
});

@Controller('feedback-learning')
export class FeedbackLearningController {
  constructor(private readonly service: FeedbackLearningService) {}

  @Get('repositories/:repositoryId/report')
  async getReport(
    @Param('repositoryId') repositoryId: string,
    @Query('minSamples') minSamples?: string,
    @Query('rejectionThreshold') rejectionThreshold?: string,
  ): Promise<RepositoryFeedbackReport> {
    return this.service.analyzeRepositoryFeedback(repositoryId, {
      minSamples: minSamples ? Number(minSamples) : undefined,
      rejectionThreshold: rejectionThreshold
        ? Number(rejectionThreshold)
        : undefined,
    });
  }

  @Post('repositories/:repositoryId/calibrate')
  async calibrate(
    @Param('repositoryId') repositoryId: string,
    @Body() body: unknown,
  ): Promise<CalibrationRuleRecord[]> {
    const parsed = calibrateSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        'Invalid calibration payload',
        'INVALID_PAYLOAD',
        HttpStatus.BAD_REQUEST,
        parsed.error.issues,
      );
    }

    if ('autoApplyRecommended' in parsed.data) {
      return this.service.applyRecommendedCalibrations(repositoryId, {
        minSamples: parsed.data.minSamples,
        rejectionThreshold: parsed.data.rejectionThreshold,
      });
    }

    const rule = await this.service.applyCalibrationRule({
      repositoryId,
      ruleKey: parsed.data.ruleKey,
      action: parsed.data.action,
      reason: parsed.data.reason,
    });
    return [rule];
  }

  @Get('repositories/:repositoryId/calibrations')
  async listCalibrations(
    @Param('repositoryId') repositoryId: string,
  ): Promise<CalibrationRuleRecord[]> {
    return this.service.listAllCalibrations(repositoryId);
  }

  @Patch('calibrations/:ruleId')
  async toggleCalibration(
    @Param('ruleId') ruleId: string,
    @Body() body: unknown,
  ): Promise<CalibrationRuleRecord> {
    const parsed = toggleSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        'Invalid calibration toggle payload',
        'INVALID_PAYLOAD',
        HttpStatus.BAD_REQUEST,
        parsed.error.issues,
      );
    }
    return this.service.toggleCalibration(ruleId, parsed.data.enabled);
  }
}
