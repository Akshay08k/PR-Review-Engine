import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { z } from 'zod';
import { AppError } from '../../infrastructure/errors/app.error';
import { AuthenticatedRequest } from '../../infrastructure/security/security-auth.guard';
import { SymbolKind } from './code-understanding/code-understanding.types';
import {
  IndexedImportRecord,
  IndexedReferenceRecord,
  IndexedSymbolRecord,
  IndexRevisionResult,
  RevisionFreshnessStatus,
  TextSearchMatch,
  TraversalResult,
} from './knowledge/knowledge.types';
import { RepositoryKnowledgeService } from './knowledge/repository-knowledge.service';
import { RepositoryIntelligenceService } from './repository-intelligence.service';
import {
  RepositoryFileRecord,
  RepositoryRecord,
  RepositoryRevisionRecord,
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
  constructor(
    private readonly service: RepositoryIntelligenceService,
    private readonly knowledge: RepositoryKnowledgeService,
  ) {}

  @Post()
  async register(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<RepositoryRecord> {
    const parsed = registerRepoSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        'Invalid repository registration payload',
        'INVALID_PAYLOAD',
        HttpStatus.BAD_REQUEST,
        parsed.error.issues,
      );
    }
    return this.service.registerRepository({
      ...parsed.data,
      tenantId: req.principal?.tenantId,
    });
  }

  @Get()
  async list(@Req() req: AuthenticatedRequest): Promise<RepositoryRecord[]> {
    const repos = await this.service.listRepositories(req.principal?.tenantId);
    const allowed = req.principal?.allowedRepositoryIds;
    return allowed ? repos.filter((r) => allowed.includes(r.id)) : repos;
  }

  @Get(':id/revisions')
  async listRevisions(
    @Param('id') id: string,
  ): Promise<RepositoryRevisionRecord[]> {
    return this.service.listRevisions(id);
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

  @Post(':id/index')
  async indexRevision(
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<IndexRevisionResult> {
    const parsed = scanRepoSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new AppError(
        'Invalid index payload',
        'INVALID_PAYLOAD',
        HttpStatus.BAD_REQUEST,
        parsed.error.issues,
      );
    }
    return this.knowledge.indexRevision(id, parsed.data.ref);
  }

  @Get(':id/revisions/:commitSha/freshness')
  async freshness(
    @Param('id') id: string,
    @Param('commitSha') commitSha: string,
  ): Promise<RevisionFreshnessStatus> {
    return this.knowledge.checkFreshness(id, commitSha);
  }

  @Get(':id/revisions/:commitSha/symbols')
  async searchSymbols(
    @Param('id') id: string,
    @Param('commitSha') commitSha: string,
    @Query('q') q = '',
    @Query('kind') kind?: SymbolKind,
    @Query('limit') limit?: string,
  ): Promise<IndexedSymbolRecord[]> {
    return this.knowledge.searchSymbols(
      id,
      commitSha,
      q,
      kind,
      limit ? Number(limit) : undefined,
    );
  }

  @Get(':id/revisions/:commitSha/callers')
  async findCallers(
    @Param('id') id: string,
    @Param('commitSha') commitSha: string,
    @Query('symbol') symbol = '',
  ): Promise<IndexedReferenceRecord[]> {
    return this.knowledge.findCallers(id, commitSha, symbol);
  }

  @Get(':id/revisions/:commitSha/callees')
  async findCallees(
    @Param('id') id: string,
    @Param('commitSha') commitSha: string,
    @Query('file') file = '',
  ): Promise<{
    imports: IndexedImportRecord[];
    references: IndexedReferenceRecord[];
  }> {
    return this.knowledge.findCallees(id, commitSha, file);
  }

  @Get(':id/revisions/:commitSha/traverse')
  async traverse(
    @Param('id') id: string,
    @Param('commitSha') commitSha: string,
    @Query('file') file = '',
    @Query('depth') depth?: string,
  ): Promise<TraversalResult> {
    return this.knowledge.traverseRelatedFiles(
      id,
      commitSha,
      file,
      depth ? Number(depth) : undefined,
    );
  }

  @Get(':id/search')
  async searchText(
    @Param('id') id: string,
    @Query('q') q = '',
    @Query('glob') glob?: string,
    @Query('commitSha') commitSha?: string,
  ): Promise<TextSearchMatch[]> {
    if (!q.trim()) {
      throw new AppError(
        'Query parameter "q" is required',
        'INVALID_PAYLOAD',
        HttpStatus.BAD_REQUEST,
      );
    }
    return this.knowledge.searchText(id, { query: q, glob, commitSha });
  }
}
