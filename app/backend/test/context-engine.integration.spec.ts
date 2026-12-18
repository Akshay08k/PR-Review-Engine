import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/infrastructure/database/database.service';
import { MigrationService } from '../src/infrastructure/database/migration.service';
import { ContextEngineRepository } from '../src/modules/context-engine/context-engine.repository';
import { ContextEngineService } from '../src/modules/context-engine/context-engine.service';
import { PrIntegrationService } from '../src/modules/pr-integration/pr-integration.service';
import { RepositoryIntelligenceService } from '../src/modules/repository-intelligence/repository-intelligence.service';

const execFileAsync = promisify(execFile);

async function runGit(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd });
  return stdout.trim();
}

describe('Phase 5 — Context Engine Integration (3-layer storage, cache, recovery & cleanup)', () => {
  let moduleRef: TestingModule;
  let db: DatabaseService;
  let repoService: RepositoryIntelligenceService;
  let prService: PrIntegrationService;
  let contextService: ContextEngineService;
  let contextRepo: ContextEngineRepository;
  let dbAvailable = false;
  let repoDir: string;
  let repositoryId: string;
  let baseSha: string;
  let headSha1: string;
  let headSha2: string;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    db = moduleRef.get(DatabaseService);
    repoService = moduleRef.get(RepositoryIntelligenceService);
    prService = moduleRef.get(PrIntegrationService);
    contextService = moduleRef.get(ContextEngineService);
    contextRepo = moduleRef.get(ContextEngineRepository);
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

      repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pr-review-ctx-'));
      await runGit(repoDir, ['init', '-b', 'main']);
      await runGit(repoDir, ['config', 'user.email', 'test@example.com']);
      await runGit(repoDir, ['config', 'user.name', 'Test User']);

      await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
      await fs.mkdir(path.join(repoDir, 'test'), { recursive: true });

      await fs.writeFile(
        path.join(repoDir, 'src', 'tax.ts'),
        'export function computeTax(amount: number): number { return amount * 0.1; }\n',
        'utf8',
      );
      await fs.writeFile(
        path.join(repoDir, 'src', 'order.ts'),
        [
          "import { computeTax } from './tax';",
          'export function calculateOrder(amount: number): number {',
          '  return amount + computeTax(amount);',
          '}',
        ].join('\n'),
        'utf8',
      );
      await fs.writeFile(
        path.join(repoDir, 'src', 'api.ts'),
        [
          "import { calculateOrder } from './order';",
          'export function submitOrder(amount: number): number {',
          '  return calculateOrder(amount);',
          '}',
        ].join('\n'),
        'utf8',
      );
      await fs.writeFile(
        path.join(repoDir, 'src', 'unrelated.ts'),
        'export const unrelated = 42;\n',
        'utf8',
      );
      await fs.writeFile(
        path.join(repoDir, 'test', 'order.spec.ts'),
        [
          "import { calculateOrder } from '../src/order';",
          'export function verifyOrder() { return calculateOrder(100); }',
        ].join('\n'),
        'utf8',
      );

      await runGit(repoDir, ['add', '.']);
      await runGit(repoDir, ['commit', '-m', 'Base repo']);
      baseSha = await runGit(repoDir, ['rev-parse', 'HEAD']);

      await runGit(repoDir, ['checkout', '-b', 'feat/order-fee']);
      await fs.writeFile(
        path.join(repoDir, 'src', 'order.ts'),
        [
          "import { computeTax } from './tax';",
          'export function calculateOrder(amount: number): number {',
          '  return amount + computeTax(amount) + 5;',
          '}',
        ].join('\n'),
        'utf8',
      );
      await runGit(repoDir, ['add', '.']);
      await runGit(repoDir, ['commit', '-m', 'Add handling fee']);
      headSha1 = await runGit(repoDir, ['rev-parse', 'HEAD']);

      await fs.writeFile(
        path.join(repoDir, 'src', 'order.ts'),
        [
          "import { computeTax } from './tax';",
          'export function calculateOrder(amount: number): number {',
          '  return amount + computeTax(amount) + 10;',
          '}',
        ].join('\n'),
        'utf8',
      );
      await runGit(repoDir, ['add', '.']);
      await runGit(repoDir, ['commit', '-m', 'Adjust handling fee']);
      headSha2 = await runGit(repoDir, ['rev-parse', 'HEAD']);
    }
  }, 25000);

  afterAll(async () => {
    if (dbAvailable && repoDir) {
      await db.query('DELETE FROM repositories WHERE root_path = $1', [repoDir]);
      await fs.rm(repoDir, { recursive: true, force: true });
    }
    await moduleRef.close();
  });

  it('assembles diff-first context, isolates sessions per commit, validates cache, handles failures, and cleans up sessions independently', async () => {
    if (!dbAvailable) {
      return;
    }

    const repo = await repoService.registerRepository({
      name: `ctx-repo-${Date.now()}`,
      rootPath: repoDir,
      defaultBranch: 'main',
    });
    repositoryId = repo.id;

    // 1. Ingest PR at commit 1 and prepare context
    const pr1 = await prService.ingestPullRequest({
      repositoryId,
      externalPrNumber: 101,
      title: 'Add order handling fee',
      description: 'Adds a flat handling fee to order calculation.',
      author: 'alice',
      sourceBranch: 'feat/order-fee',
      targetBranch: 'main',
      baseRef: baseSha,
      headRef: headSha1,
    });

    const bundle1 = await contextService.prepareContextForPrRevision(
      pr1.revision.id,
    );

    expect(bundle1.headCommitSha).toBe(headSha1);
    expect(bundle1.items.some((i) => i.sourceType === 'pr_diff')).toBe(true);
    expect(
      bundle1.items.some(
        (i) => i.sourceType === 'changed_file' && i.filePath === 'src/order.ts',
      ),
    ).toBe(true);
    expect(
      bundle1.items.some(
        (i) => i.sourceType === 'callee' && i.filePath === 'src/tax.ts',
      ),
    ).toBe(true);
    expect(
      bundle1.items.some(
        (i) => i.sourceType === 'caller' && i.filePath === 'src/api.ts',
      ),
    ).toBe(true);
    expect(
      bundle1.items.some(
        (i) =>
          i.sourceType === 'related_test' && i.filePath === 'test/order.spec.ts',
      ),
    ).toBe(true);
    expect(
      bundle1.items.some((i) => i.filePath === 'src/unrelated.ts'),
    ).toBe(false);
    expect(bundle1.limitations.length).toBeGreaterThan(0);

    // 2. New commit on same PR creates a distinct session and reuses cache only for unchanged files
    const pr2 = await prService.ingestPullRequest({
      repositoryId,
      externalPrNumber: 101,
      title: 'Add order handling fee',
      description: 'Adds a flat handling fee to order calculation.',
      author: 'alice',
      sourceBranch: 'feat/order-fee',
      targetBranch: 'main',
      baseRef: baseSha,
      headRef: headSha2,
    });

    const bundle2 = await contextService.prepareContextForPrRevision(
      pr2.revision.id,
    );

    expect(bundle2.sessionId).not.toBe(bundle1.sessionId);
    expect(bundle2.headCommitSha).toBe(headSha2);
    expect(bundle2.stats.cacheHits).toBeGreaterThan(0); // tax.ts, api.ts, order.spec.ts reused
    expect(bundle2.stats.cacheMisses).toBeGreaterThan(0); // src/order.ts changed hash -> refreshed

    // 3. Failure recording & retry limit enforcement
    const retryTestSession = await contextRepo.getOrCreateSession({
      prRevisionId: pr2.revision.id,
      repositoryId,
      headCommitSha: 'ffffffffffffffffffffffffffffffffffffffff',
      tokenBudget: 1000,
      maxRetries: 2,
      expiresAt: new Date(Date.now() + 60_000),
    });

    const afterFirstFail = await contextRepo.recordSessionFailure(
      retryTestSession.id,
      {
        code: 'TRANSIENT_GIT_ERROR',
        message: 'temporary timeout',
        userMessage: 'graceful',
        retryable: true,
        failedAt: new Date().toISOString(),
      },
    );
    expect(afterFirstFail.status).toBe('pending');
    expect(afterFirstFail.retryCount).toBe(1);

    const afterSecondFail = await contextRepo.recordSessionFailure(
      retryTestSession.id,
      {
        code: 'TRANSIENT_GIT_ERROR',
        message: 'temporary timeout again',
        userMessage: 'graceful',
        retryable: true,
        failedAt: new Date().toISOString(),
      },
    );
    expect(afterSecondFail.status).toBe('failed');
    expect(afterSecondFail.retryCount).toBe(2);

    // 4. Independent cleanup: expire session 1, clean up, verify cache & history survive
    await db.query(
      "UPDATE pr_context_sessions SET expires_at = NOW() - INTERVAL '1 day' WHERE id = $1",
      [bundle1.sessionId],
    );
    const cleanupRes = await contextService.cleanupExpiredSessions();
    expect(cleanupRes.deletedCount).toBeGreaterThanOrEqual(1);

    const deletedSession = await contextRepo.findSessionById(bundle1.sessionId);
    expect(deletedSession).toBeNull();

    const survivingSession2 = await contextRepo.findSessionById(
      bundle2.sessionId,
    );
    expect(survivingSession2).not.toBeNull();

    const cacheCount = await db.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM reusable_context_cache WHERE repository_id = $1',
      [repositoryId],
    );
    expect(Number(cacheCount.rows[0].count)).toBeGreaterThan(0);

    const historyEntries = await contextRepo.listHistoryForRepository(
      repositoryId,
      10,
    );
    expect(historyEntries.length).toBeGreaterThanOrEqual(2);
  }, 40000);
});
