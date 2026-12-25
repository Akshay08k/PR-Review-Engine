import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import { AppEnv } from '../config/env.schema';
import { DatabaseService } from '../database/database.service';
import { AppError } from '../errors/app.error';
import { SecurityAuditService } from './security-audit.service';
import {
  AuthPrincipal,
  DEFAULT_TENANT_ID,
  SecurityRole,
} from './security.types';

function hashToken(plaintext: string): string {
  return createHash('sha256').update(plaintext, 'utf8').digest('hex');
}

@Injectable()
export class SecurityService {
  constructor(
    private readonly config: ConfigService<AppEnv, true>,
    private readonly database: DatabaseService,
    private readonly audit: SecurityAuditService,
  ) {}

  async createTenant(params: {
    slug: string;
    name: string;
  }): Promise<{ id: string; slug: string; name: string }> {
    const res = await this.database.query<{
      id: string;
      slug: string;
      name: string;
    }>(
      `
      INSERT INTO tenants (slug, name)
      VALUES ($1, $2)
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
      RETURNING id, slug, name
      `,
      [params.slug, params.name],
    );
    return res.rows[0];
  }

  async issueApiToken(params: {
    tenantId: string;
    userId: string;
    role?: SecurityRole;
    allowedRepositoryIds?: string[] | null;
    expiresInDays?: number;
  }): Promise<{ id: string; token: string; tenantId: string; userId: string; role: SecurityRole }> {
    const plaintext = `prrev_${randomBytes(24).toString('hex')}`;
    const tokenHash = hashToken(plaintext);
    const expiresAt = params.expiresInDays
      ? new Date(Date.now() + params.expiresInDays * 24 * 60 * 60 * 1000)
      : null;

    const res = await this.database.query<{
      id: string;
      tenant_id: string;
      user_id: string;
      role: SecurityRole;
    }>(
      `
      INSERT INTO api_tokens (
        tenant_id, user_id, role, token_hash, allowed_repository_ids, expires_at
      )
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id, tenant_id, user_id, role
      `,
      [
        params.tenantId,
        params.userId,
        params.role ?? 'reviewer',
        tokenHash,
        params.allowedRepositoryIds ?? null,
        expiresAt,
      ],
    );

    const row = res.rows[0];
    await this.audit.recordEvent({
      tenantId: row.tenant_id,
      actorId: row.user_id,
      eventType: 'token_issued',
      resourceType: 'api_token',
      resourceId: row.id,
      outcome: 'allowed',
      metadata: { role: row.role },
    });

    return {
      id: row.id,
      token: plaintext,
      tenantId: row.tenant_id,
      userId: row.user_id,
      role: row.role,
    };
  }

  async revokeApiToken(tokenId: string): Promise<void> {
    const res = await this.database.query<{
      id: string;
      tenant_id: string;
      user_id: string;
    }>(
      `
      UPDATE api_tokens
      SET revoked_at = NOW()
      WHERE id = $1
      RETURNING id, tenant_id, user_id
      `,
      [tokenId],
    );
    if (!res.rows[0]) {
      throw new AppError(
        `API token not found: ${tokenId}`,
        'TOKEN_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }
    await this.audit.recordEvent({
      tenantId: res.rows[0].tenant_id,
      actorId: res.rows[0].user_id,
      eventType: 'token_revoked',
      resourceType: 'api_token',
      resourceId: tokenId,
      outcome: 'allowed',
    });
  }

  async rotateApiToken(tokenId: string): Promise<{
    id: string;
    token: string;
    tenantId: string;
    userId: string;
    role: SecurityRole;
  }> {
    const existing = await this.database.query<{
      id: string;
      tenant_id: string;
      user_id: string;
      role: SecurityRole;
      allowed_repository_ids: string[] | null;
    }>(
      'SELECT id, tenant_id, user_id, role, allowed_repository_ids FROM api_tokens WHERE id = $1',
      [tokenId],
    );
    if (!existing.rows[0]) {
      throw new AppError(
        `API token not found: ${tokenId}`,
        'TOKEN_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }
    await this.revokeApiToken(tokenId);
    return this.issueApiToken({
      tenantId: existing.rows[0].tenant_id,
      userId: existing.rows[0].user_id,
      role: existing.rows[0].role,
      allowedRepositoryIds: existing.rows[0].allowed_repository_ids,
    });
  }

  async authenticateHeaders(
    headers: Record<string, string | string[] | undefined>,
  ): Promise<AuthPrincipal> {
    const authHeader = this.readHeader(headers, 'authorization');
    const apiKeyHeader = this.readHeader(headers, 'x-api-key');
    const rawToken =
      authHeader?.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length).trim()
        : apiKeyHeader?.trim();

    const authRequired =
      this.config.get('SECURITY_AUTH_REQUIRED', { infer: true }) ?? false;

    if (!rawToken) {
      if (authRequired) {
        await this.audit.recordEvent({
          eventType: 'auth_failed',
          outcome: 'denied',
          metadata: { reason: 'missing_credentials' },
        });
        throw new AppError(
          'Authentication credentials are required',
          'UNAUTHORIZED',
          HttpStatus.UNAUTHORIZED,
        );
      }

      const requestedTenant = this.readHeader(headers, 'x-tenant-id');
      return {
        tenantId: requestedTenant || DEFAULT_TENANT_ID,
        userId: this.readHeader(headers, 'x-user-id') || 'local-dev',
        role: 'admin',
        tokenId: null,
        allowedRepositoryIds: null,
      };
    }

    const tokenHash = hashToken(rawToken);
    const res = await this.database.query<{
      id: string;
      tenant_id: string;
      user_id: string;
      role: SecurityRole;
      allowed_repository_ids: string[] | null;
      revoked_at: Date | null;
      expires_at: Date | null;
    }>('SELECT * FROM api_tokens WHERE token_hash = $1', [tokenHash]);

    const record = res.rows[0];
    const isExpired =
      record?.expires_at && new Date(record.expires_at).getTime() <= Date.now();

    if (!record || record.revoked_at || isExpired) {
      await this.audit.recordEvent({
        tenantId: record?.tenant_id ?? null,
        actorId: record?.user_id ?? null,
        eventType: 'auth_failed',
        outcome: 'denied',
        metadata: {
          reason: !record
            ? 'invalid_token'
            : record.revoked_at
              ? 'revoked_token'
              : 'expired_token',
        },
      });
      throw new AppError(
        'Invalid, revoked, or expired API token',
        'UNAUTHORIZED',
        HttpStatus.UNAUTHORIZED,
      );
    }

    return {
      tenantId: record.tenant_id,
      userId: record.user_id,
      role: record.role,
      tokenId: record.id,
      allowedRepositoryIds: record.allowed_repository_ids,
    };
  }

  async assertRepositoryAccess(
    principal: AuthPrincipal,
    repositoryId: string,
  ): Promise<void> {
    const res = await this.database.query<{ tenant_id: string }>(
      'SELECT tenant_id FROM repositories WHERE id = $1',
      [repositoryId],
    );
    if (!res.rows[0]) {
      throw new AppError(
        `Repository not found: ${repositoryId}`,
        'REPOSITORY_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }

    const repoTenantId = res.rows[0].tenant_id;
    const tenantMismatch = repoTenantId !== principal.tenantId;
    const scopeDenied =
      principal.allowedRepositoryIds !== null &&
      !principal.allowedRepositoryIds.includes(repositoryId);

    if (tenantMismatch || scopeDenied) {
      await this.audit.recordEvent({
        tenantId: principal.tenantId,
        actorId: principal.userId,
        eventType: 'access_denied',
        resourceType: 'repository',
        resourceId: repositoryId,
        outcome: 'denied',
        metadata: {
          reason: tenantMismatch ? 'tenant_isolation' : 'repository_scope',
        },
      });
      throw new AppError(
        'Access denied for repository',
        'FORBIDDEN',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  async resolveRepositoryIdForResource(params: {
    repositoryId?: string;
    prRevisionId?: string;
    pullRequestId?: string;
    sessionId?: string;
    jobId?: string;
  }): Promise<string | null> {
    if (params.repositoryId) {
      return params.repositoryId;
    }
    if (params.prRevisionId) {
      const res = await this.database.query<{ repository_id: string }>(
        `
        SELECT pr.repository_id
        FROM pr_revisions r
        INNER JOIN pull_requests pr ON pr.id = r.pull_request_id
        WHERE r.id = $1
        `,
        [params.prRevisionId],
      );
      return res.rows[0]?.repository_id ?? null;
    }
    if (params.pullRequestId) {
      const res = await this.database.query<{ repository_id: string }>(
        'SELECT repository_id FROM pull_requests WHERE id = $1',
        [params.pullRequestId],
      );
      return res.rows[0]?.repository_id ?? null;
    }
    if (params.sessionId) {
      const res = await this.database.query<{ repository_id: string }>(
        'SELECT repository_id FROM pr_context_sessions WHERE id = $1',
        [params.sessionId],
      );
      return res.rows[0]?.repository_id ?? null;
    }
    if (params.jobId) {
      const res = await this.database.query<{ repository_id: string }>(
        'SELECT repository_id FROM review_jobs WHERE id = $1',
        [params.jobId],
      );
      return res.rows[0]?.repository_id ?? null;
    }
    return null;
  }

  async purgeRepositoryData(
    principal: AuthPrincipal,
    repositoryId: string,
  ): Promise<{ purged: boolean; repositoryId: string }> {
    await this.assertRepositoryAccess(principal, repositoryId);
    if (principal.role === 'viewer') {
      throw new AppError(
        'Viewers cannot purge repository data',
        'FORBIDDEN',
        HttpStatus.FORBIDDEN,
      );
    }

    await this.database.query('DELETE FROM repositories WHERE id = $1', [
      repositoryId,
    ]);

    await this.audit.recordEvent({
      tenantId: principal.tenantId,
      actorId: principal.userId,
      eventType: 'repository_purged',
      resourceType: 'repository',
      resourceId: repositoryId,
      outcome: 'allowed',
    });

    return { purged: true, repositoryId };
  }

  private readHeader(
    headers: Record<string, string | string[] | undefined>,
    name: string,
  ): string | undefined {
    const target = name.toLowerCase();
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === target) {
        return Array.isArray(v) ? v[0] : v;
      }
    }
    return undefined;
  }
}
