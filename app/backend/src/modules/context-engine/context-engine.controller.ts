import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { AppError } from '../../infrastructure/errors/app.error';
import {
  PrContextSessionRecord,
  PreparedContextBundle,
} from './context-engine.types';
import { ContextEngineService } from './context-engine.service';

const prepareOptionsSchema = z.object({
  tokenBudget: z.number().int().positive().optional(),
  maxBatchFiles: z.number().int().positive().optional(),
  maxRetries: z.number().int().nonnegative().optional(),
  retentionDays: z.number().int().positive().optional(),
  forceRecompute: z.boolean().optional(),
});

@Controller('context')
export class ContextEngineController {
  constructor(private readonly service: ContextEngineService) {}

  @Post('prepare/:prRevisionId')
  async prepare(
    @Param('prRevisionId') prRevisionId: string,
    @Body() body: unknown,
  ): Promise<PreparedContextBundle> {
    const parsed = prepareOptionsSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new AppError(
        'Invalid context preparation options',
        'INVALID_PAYLOAD',
        HttpStatus.BAD_REQUEST,
        parsed.error.issues,
      );
    }
    return this.service.prepareContextForPrRevision(prRevisionId, parsed.data);
  }

  @Get('sessions/:sessionId')
  async getSession(
    @Param('sessionId') sessionId: string,
  ): Promise<PrContextSessionRecord> {
    return this.service.getSessionOrThrow(sessionId);
  }

  @Post('cleanup')
  async cleanup(): Promise<{ deletedCount: number }> {
    return this.service.cleanupExpiredSessions();
  }
}
