import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { z } from 'zod';
import { AppError } from '../errors/app.error';
import { SecurityAuditService } from './security-audit.service';
import { AuthenticatedRequest } from './security-auth.guard';
import { SecurityService } from './security.service';
import {
  AuthPrincipal,
  DEFAULT_TENANT_ID,
  SecurityAuditLogRecord,
} from './security.types';

const createTenantSchema = z.object({
  slug: z.string().min(2).max(64),
  name: z.string().min(1),
});

const issueTokenSchema = z.object({
  tenantId: z.string().uuid(),
  userId: z.string().min(1),
  role: z.enum(['admin', 'reviewer', 'viewer']).optional(),
  allowedRepositoryIds: z.array(z.string().uuid()).nullable().optional(),
  expiresInDays: z.number().int().positive().optional(),
});

@Controller('security')
export class SecurityController {
  constructor(
    private readonly security: SecurityService,
    private readonly audit: SecurityAuditService,
  ) {}

  @Post('tenants')
  async createTenant(
    @Body() body: unknown,
  ): Promise<{ id: string; slug: string; name: string }> {
    const parsed = createTenantSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        'Invalid tenant payload',
        'INVALID_PAYLOAD',
        HttpStatus.BAD_REQUEST,
        parsed.error.issues,
      );
    }
    return this.security.createTenant(parsed.data);
  }

  @Post('tokens')
  async issueToken(@Body() body: unknown): Promise<{
    id: string;
    token: string;
    tenantId: string;
    userId: string;
    role: string;
  }> {
    const parsed = issueTokenSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        'Invalid token payload',
        'INVALID_PAYLOAD',
        HttpStatus.BAD_REQUEST,
        parsed.error.issues,
      );
    }
    return this.security.issueApiToken(parsed.data);
  }

  @Post('tokens/:tokenId/rotate')
  async rotateToken(@Param('tokenId') tokenId: string): Promise<{
    id: string;
    token: string;
    tenantId: string;
    userId: string;
    role: string;
  }> {
    return this.security.rotateApiToken(tokenId);
  }

  @Delete('tokens/:tokenId')
  async revokeToken(
    @Param('tokenId') tokenId: string,
  ): Promise<{ revoked: boolean }> {
    await this.security.revokeApiToken(tokenId);
    return { revoked: true };
  }

  @Delete('repositories/:repositoryId/purge')
  async purgeRepository(
    @Param('repositoryId') repositoryId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<{ purged: boolean; repositoryId: string }> {
    const principal: AuthPrincipal = req.principal ?? {
      tenantId: DEFAULT_TENANT_ID,
      userId: 'local-dev',
      role: 'admin',
      tokenId: null,
      allowedRepositoryIds: null,
    };
    return this.security.purgeRepositoryData(principal, repositoryId);
  }

  @Get('audit-logs')
  async listAuditLogs(
    @Req() req: AuthenticatedRequest,
    @Query('limit') limit?: string,
  ): Promise<SecurityAuditLogRecord[]> {
    return this.audit.listEvents({
      tenantId: req.principal?.tenantId,
      limit: limit ? Number(limit) : undefined,
    });
  }
}
