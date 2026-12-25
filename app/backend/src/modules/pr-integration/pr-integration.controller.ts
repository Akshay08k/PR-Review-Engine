import {
  Body,
  Controller,
  Get,
  Headers,
  HttpStatus,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { z } from 'zod';
import { AppError } from '../../infrastructure/errors/app.error';
import { PublicRoute } from '../../infrastructure/security/security-auth.guard';
import {
  IngestPullRequestResult,
  PrChangedFileRecord,
  PrRevisionRecord,
  PullRequestRecord,
} from './git-provider.types';
import { PrIntegrationService } from './pr-integration.service';

const ingestPrSchema = z.object({
  repositoryId: z.string().uuid(),
  provider: z.enum(['github', 'local']).optional(),
  externalPrNumber: z.number().int().positive(),
  title: z.string().min(1),
  description: z.string().optional(),
  author: z.string().min(1),
  sourceBranch: z.string().min(1),
  targetBranch: z.string().min(1),
  baseRef: z.string().min(1),
  headRef: z.string().min(1),
  status: z.enum(['open', 'closed', 'merged']).optional(),
});

@Controller()
export class PrIntegrationController {
  constructor(private readonly service: PrIntegrationService) {}

  @PublicRoute()
  @Post('webhooks/github')
  async handleGitHubWebhook(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Req() req: { rawBody?: Buffer },
    @Body() payload: unknown,
  ): Promise<{ ignored: boolean; result?: IngestPullRequestResult }> {
    const rawBody =
      req.rawBody ?? Buffer.from(JSON.stringify(payload ?? {}), 'utf8');
    return this.service.handleWebhook({
      provider: 'github',
      headers,
      rawBody,
      payload,
    });
  }

  @Post('pull-requests/ingest')
  async ingest(@Body() body: unknown): Promise<IngestPullRequestResult> {
    const parsed = ingestPrSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        'Invalid pull request ingestion payload',
        'INVALID_PAYLOAD',
        HttpStatus.BAD_REQUEST,
        parsed.error.issues,
      );
    }
    return this.service.ingestPullRequest(parsed.data);
  }

  @Get('pull-requests/repository/:repositoryId')
  async listByRepository(@Param('repositoryId') repositoryId: string): Promise<
    Array<{ pullRequest: PullRequestRecord; latestRevision: PrRevisionRecord | null }>
  > {
    return this.service.listPullRequestsForRepository(repositoryId);
  }

  @Get('pull-requests/:id')
  async getPullRequest(@Param('id') id: string): Promise<{
    pullRequest: PullRequestRecord;
    revisions: PrRevisionRecord[];
  }> {
    return this.service.getPullRequestWithRevisions(id);
  }

  @Get('pull-requests/revisions/:revisionId/files')
  async getChangedFiles(
    @Param('revisionId') revisionId: string,
  ): Promise<PrChangedFileRecord[]> {
    return this.service.getChangedFiles(revisionId);
  }
}
