import { Body, Controller, HttpStatus, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { AppError } from '../../infrastructure/errors/app.error';
import { PrDecisionReport } from './decision-engine.types';
import { DecisionEngineService } from './decision-engine.service';

const evaluateRequestSchema = z.object({
  includeImpactAnalysis: z.boolean().optional(),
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

@Controller('decision-engine')
export class DecisionEngineController {
  constructor(private readonly service: DecisionEngineService) {}

  @Post('evaluate/:prRevisionId')
  async evaluatePrRevision(
    @Param('prRevisionId') prRevisionId: string,
    @Body() body: unknown,
  ): Promise<PrDecisionReport> {
    const parsed = evaluateRequestSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new AppError(
        'Invalid decision evaluation payload',
        'INVALID_PAYLOAD',
        HttpStatus.BAD_REQUEST,
        parsed.error.issues,
      );
    }
    return this.service.evaluatePrRevision(prRevisionId, parsed.data);
  }
}
