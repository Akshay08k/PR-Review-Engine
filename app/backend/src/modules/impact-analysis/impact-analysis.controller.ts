import { Body, Controller, HttpStatus, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { AppError } from '../../infrastructure/errors/app.error';
import { ImpactAnalysisReport } from './impact-analysis.types';
import { ImpactAnalysisService } from './impact-analysis.service';

const analyzePrOptionsSchema = z.object({
  maxDepth: z.number().int().min(1).max(4).optional(),
  maxImpactedFiles: z.number().int().min(1).max(500).optional(),
});

const analyzeChangesSchema = z.object({
  commitSha: z.string().min(7),
  changedFilePaths: z.array(z.string().min(1)).min(1),
  changedSymbolNames: z.array(z.string().min(1)).optional(),
  maxDepth: z.number().int().min(1).max(4).optional(),
  maxImpactedFiles: z.number().int().min(1).max(500).optional(),
});

@Controller('impact-analysis')
export class ImpactAnalysisController {
  constructor(private readonly service: ImpactAnalysisService) {}

  @Post('pr-revisions/:prRevisionId')
  async analyzePrRevision(
    @Param('prRevisionId') prRevisionId: string,
    @Body() body: unknown,
  ): Promise<ImpactAnalysisReport> {
    const parsed = analyzePrOptionsSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new AppError(
        'Invalid impact analysis options',
        'INVALID_PAYLOAD',
        HttpStatus.BAD_REQUEST,
        parsed.error.issues,
      );
    }
    return this.service.analyzePrRevision(prRevisionId, parsed.data);
  }

  @Post('repositories/:repositoryId/analyze')
  async analyzeChanges(
    @Param('repositoryId') repositoryId: string,
    @Body() body: unknown,
  ): Promise<ImpactAnalysisReport> {
    const parsed = analyzeChangesSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        'Invalid impact analysis request',
        'INVALID_PAYLOAD',
        HttpStatus.BAD_REQUEST,
        parsed.error.issues,
      );
    }
    return this.service.analyzeChanges({
      repositoryId,
      ...parsed.data,
    });
  }
}
