import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
// eslint-disable-next-line @typescript-eslint/no-require-imports
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/infrastructure/database/database.service';
import { MigrationService } from '../src/infrastructure/database/migration.service';
import { JobsRepository } from '../src/infrastructure/jobs/jobs.repository';
import { SecurityAuditService } from '../src/infrastructure/security/security-audit.service';
import { SecurityService } from '../src/infrastructure/security/security.service';
import { ContextEngineService } from '../src/modules/context-engine/context-engine.service';
import { PrIntegrationService } from '../src/modules/pr-integration/pr-integration.service';
import { RepositoryIntelligenceService } from '../src/modules/repository-intelligence/repository-intelligence.service';

const execFileAsync = promisify(execFile);

async function runGit(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd });
  return stdout.trim();
}

describe('Phase 11 — Security, Tenant Isolation, Token Rotation & Job Recovery (Integration)', () => {
  let moduleRef: TestingModule;
  let app: INestApplication;
  let db: DatabaseService;
  let security: SecurityService;
  let audit: SecurityAuditService;
  let repoService: RepositoryIntelligenceService;
  let prService: PrIntegrationService;
  let contextService: ContextEngineService;
  let jobsRepo: JobsRepository;
  let dbAvailable = false;
  let repoDir: string;
  let baseSha: string;
  let headSha: string;
  let tenantAId: string;
  let tenantBId: string;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    db = moduleRef.get(DatabaseService);
    dbAvailable = await db.healthCheck();

    if (dbAvailable) {
      const migrations = moduleRef.get(MigrationService);
      await migrations.runMigrations(
        path.join(
          __dirname,
          '..',
          'src',
          'infrastructure',
          'database',
          'migrations',
        ),
      );

      app = moduleRef.createNestApplication();
      await app.init();

      security = moduleRef.get(SecurityService);
      audit = moduleRef.get(SecurityAuditService);
      repoService = moduleRef.get(RepositoryIntelligenceService);
      prService = moduleRef.get(PrIntegrationService);
      contextService = moduleRef.get(ContextEngineService);
      jobsRepo = moduleRef.get(JobsRepository);

      const tA = await security.createTenant({
        slug: `tenant-a-${Date.now()}`,
        name: 'Tenant A',
      });
      const tB = await security.createTenant({
        slug: `tenant-b-${Date.now()}`,
        name: 'Tenant B',
      });
      tenantAId = tA.id;
      tenantBId = tB.id;

      repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pr-review-sec-'));
      await runGit(repoDir, ['init', '-b', 'main']);
      await runGit(repoDir, ['config', 'user.email', 'sec@example.com']);
      await runGit(repoDir, ['config', 'user.name', 'Sec User']);
      await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
      await fs.writeFile(
        path.join(repoDir, 'src', 'secrets.ts'),
        'export const v = 1;\n',
        'utf8',
      );
      await runGit(repoDir, ['add', '.']);
      await runGit(repoDir, ['commit', '-m', 'Base']);
      baseSha = await runGit(repoDir, ['rev-parse', 'HEAD']);

      await runGit(repoDir, ['checkout', '-b', 'feat/key']);
      await fs.writeFile(
        path.join(repoDir, 'src', 'secrets.ts'),
        'export const apiKey = "sk-1234567890abcdef123456";\n',
        'utf8',
      );
      await runGit(repoDir, ['add', '.']);
      await runGit(repoDir, ['commit', '-m', 'Add key']);
      headSha = await runGit(repoDir, ['rev-parse', 'HEAD']);
    }
  }, 30000);

  afterAll(async () => {
    if (dbAvailable) {
      if (repoDir) {
        await db.query('DELETE FROM repositories WHERE root_path = $1', [
          repoDir,
        ]);
        await fs.rm(repoDir, { recursive: true, force: true });
      }
      if (tenantAId) {
        await db.query('DELETE FROM tenants WHERE id = $1', [tenantAId]);
      }
      if (tenantBId) {
        await db.query('DELETE FROM tenants WHERE id = $1', [tenantBId]);
      }
      await app.close();
    } else {
      await moduleRef.close();
    }
  }, 20000);

  it('enforces auth, tenant isolation, token rotation, cache secret redaction, stale job recovery, and audit logging', async () => {
    if (!dbAvailable) {
      return;
    }

    const config = moduleRef.get(ConfigService);
    const configSpy = jest
      .spyOn(config, 'get')
      .mockImplementation((key: string) => {
        if (key === 'SECURITY_AUTH_REQUIRED') return true;
        return undefined;
      });

    try {
      const tokenA = await security.issueApiToken({
        tenantId: tenantAId,
        userId: 'alice',
        role: 'admin',
      });
      const tokenB = await security.issueApiToken({
        tenantId: tenantBId,
        userId: 'bob',
        role: 'admin',
      });

      // 1. Public health check works without auth; protected route rejects unauthenticated calls
      await request(app.getHttpServer()).get('/health').expect(200);
      await request(app.getHttpServer()).get('/repositories').expect(401);

      // 2. Tenant A registers a repository
      const repoRes = await request(app.getHttpServer())
        .post('/repositories')
        .set('Authorization', `Bearer ${tokenA.token}`)
        .send({ name: `sec-repo-${Date.now()}`, rootPath: repoDir })
        .expect(201);
      const repoId = repoRes.body.id as string;

      // 3. Tenant B cannot access Tenant A's repository
      await request(app.getHttpServer())
        .get(`/repositories/${repoId}/revisions`)
        .set('Authorization', `Bearer ${tokenB.token}`)
        .expect(403);

      // 4. Token rotation invalidates old token and activates new token
      const rotated = await security.rotateApiToken(tokenA.id);
      await request(app.getHttpServer())
        .get(`/repositories/${repoId}/revisions`)
        .set('Authorization', `Bearer ${tokenA.token}`)
        .expect(401);
      await request(app.getHttpServer())
        .get(`/repositories/${repoId}/revisions`)
        .set('Authorization', `Bearer ${rotated.token}`)
        .expect(200);

      // 5. Cache secret redaction: ReusableContextCache never stores raw secret
      const pr = await prService.ingestPullRequest({
        repositoryId: repoId,
        externalPrNumber: 901,
        title: 'Secret check',
        author: 'alice',
        sourceBranch: 'feat/key',
        targetBranch: 'main',
        baseRef: baseSha,
        headRef: headSha,
      });
      await contextService.prepareContextForPrRevision(pr.revision.id);

      const cacheRows = await db.query<{ payload: { excerpt: string } }>(
        'SELECT payload FROM reusable_context_cache WHERE repository_id = $1',
        [repoId],
      );
      expect(cacheRows.rows.length).toBeGreaterThan(0);
      for (const row of cacheRows.rows) {
        expect(row.payload.excerpt).not.toContain('sk-1234567890abcdef123456');
      }

      // 6. Stale worker lock recovery
      const staleJob = await jobsRepo.enqueueReviewJob({
        prRevisionId: pr.revision.id,
        repositoryId: repoId,
        headCommitSha: headSha,
        maxAttempts: 3,
      });
      await db.query(
        "UPDATE review_jobs SET status = 'running', attempts = 1, locked_by = 'dead-worker', locked_at = NOW() - INTERVAL '10 minutes' WHERE id = $1",
        [staleJob.id],
      );
      const recoveredCount = await jobsRepo.requeueStaleJobs(300);
      expect(recoveredCount).toBeGreaterThanOrEqual(1);
      const recoveredJob = await jobsRepo.findJobById(staleJob.id);
      expect(recoveredJob?.status).toBe('queued');

      // 7. Audit logs captured denied access (under caller tenantB) + token events (under tenantA), and purge removes repo
      const tenantBAuditLogs = await audit.listEvents({
        tenantId: tenantBId,
        limit: 20,
      });
      expect(
        tenantBAuditLogs.some(
          (e) => e.eventType === 'access_denied' && e.outcome === 'denied',
        ),
      ).toBe(true);

      const tenantAAuditLogs = await audit.listEvents({
        tenantId: tenantAId,
        limit: 20,
      });
      expect(
        tenantAAuditLogs.some((e) => e.eventType === 'token_revoked'),
      ).toBe(true);

      await request(app.getHttpServer())
        .delete(`/security/repositories/${repoId}/purge`)
        .set('Authorization', `Bearer ${rotated.token}`)
        .expect(200);

      const repoCheck = await repoService.listRepositories(tenantAId);
      expect(repoCheck.some((r) => r.id === repoId)).toBe(false);
    } finally {
      configSpy.mockRestore();
    }
  }, 45000);
});
