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
import { RepositoryIntelligenceService } from './repository-intelligence.service';
import {
  RepositoryFileRecord,
  RepositoryRecord,
  ScanRepositoryResult,
} from './repository-intelligence.types';

const registerRepoSchema = z.object({
  name: z.string().min(1),
  rootPath: z.string().min(1),
  defaultBranch: z.string().min(1).optional(),
});

const scanRepoSchema = z.object({
  ref: z.string().min(1).optional(),
});

@Controller('repositories')
export class RepositoryIntelligenceController {
  constructor(private readonly service: RepositoryIntelligenceService) {}

  @Post()
  async register(@Body() body: unknown): Promise<RepositoryRecord> {
    const parsed = registerRepoSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        'Invalid repository registration payload',
        'INVALID_PAYLOAD',
        HttpStatus.BAD_REQUEST,
        parsed.error.issues,
      );
    }
    return this.service.registerRepository(parsed.data);
  }

  @Get()
  async list(): Promise<RepositoryRecord[]> {
    return this.service.listRepositories();
  }

  @Post(':id/scan')
  async scan(
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<ScanRepositoryResult> {
    const parsed = scanRepoSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new AppError(
        'Invalid scan payload',
        'INVALID_PAYLOAD',
        HttpStatus.BAD_REQUEST,
        parsed.error.issues,
      );
    }
    return this.service.scanRepository(id, parsed.data.ref);
  }

  @Get(':id/revisions/:commitSha/files')
  async listFiles(
    @Param('id') id: string,
    @Param('commitSha') commitSha: string,
  ): Promise<RepositoryFileRecord[]> {
    return this.service.listFilesAtRevision(id, commitSha);
  }
}
