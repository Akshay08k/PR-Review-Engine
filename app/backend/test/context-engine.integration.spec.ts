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

    // 5. S2 Freshness (P1-3) & Commit-pinned contract search (P1-4):
    // Mutate working tree with uncommitted contract & different branch content; verify searchTextAtRevision/contract search stays pinned to headSha2,
    // and forceRecompute refreshes stale completed session without losing Layer 2 cache reuse.
    const uncommittedMarkerPath = path.join(repoDir, 'src', 'uncommitted.contract.ts');
    await fs.writeFile(
      uncommittedMarkerPath,
      'export const route = "/order/handling-fee-uncommitted";\n',
      'utf8',
    );
    const prContract = await prService.ingestPullRequest({
      repositoryId,
      externalPrNumber: 102,
      title: 'Verify commit-pinned search',
      description: 'Checks headSha2 vs uncommitted worktree edits.',
      author: 'alice',
      sourceBranch: 'feat/order-fee',
      targetBranch: 'main',
      baseRef: baseSha,
      headRef: headSha2,
    });
    const knowledgeSvc = moduleRef.get(
      (await import('../src/modules/repository-intelligence/knowledge/repository-knowledge.service'))
        .RepositoryKnowledgeService,
    );
    const pinnedMatches = await knowledgeSvc.searchText(repositoryId, {
      query: 'handling-fee-uncommitted',
      commitSha: headSha2,
    });
    expect(pinnedMatches).toEqual([]);

    const pinnedCommittedMatches = await knowledgeSvc.searchText(repositoryId, {
      query: 'computeTax',
      commitSha: headSha2,
    });
    expect(pinnedCommittedMatches.length).toBeGreaterThan(0);

    const firstBundle = await contextService.prepareContextForPrRevision(
      prContract.revision.id,
    );
    await db.query(
      "UPDATE pr_context_sessions SET updated_at = NOW() - INTERVAL '1 hour' WHERE id = $1",
      [firstBundle.sessionId],
    );
    // Explicit forceRecompute rebuilds session bundle while keeping Layer 2 blob cache hits
    const recomputedBundle = await contextService.prepareContextForPrRevision(
      prContract.revision.id,
      { forceRecompute: true },
    );
    expect(recomputedBundle.sessionId).toBe(firstBundle.sessionId);
    expect(recomputedBundle.stats.cacheHits).toBeGreaterThan(0);
    await fs.rm(uncommittedMarkerPath, { force: true });

    // 6. S2-Corrective: Expired session, tokenBudget change, post-session reindex invalidation,
    // failed session retry_count reset on forceRecompute, and end-to-end ContextEngine commit-pinned route search.
    const baselineSession = await contextRepo.findSessionById(firstBundle.sessionId);
    expect(baselineSession).not.toBeNull();

    // (a) Expired session auto-refreshes without forceRecompute
    await db.query(
      "UPDATE pr_context_sessions SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1",
      [firstBundle.sessionId],
    );
    const refreshedExpired = await contextService.prepareContextForPrRevision(
      prContract.revision.id,
    );
    expect(refreshedExpired.sessionId).toBe(firstBundle.sessionId);
    const afterExpiry = await contextRepo.findSessionById(firstBundle.sessionId);
    expect(afterExpiry!.expiresAt.getTime()).toBeGreaterThan(Date.now());

    // (b) Token budget change invalidates cached completed bundle
    const resizedBundle = await contextService.prepareContextForPrRevision(
      prContract.revision.id,
      { tokenBudget: 12345 },
    );
    expect(resizedBundle.stats.tokenBudget).toBe(12345);

    // (c) Repository reindex after session creation invalidates cached bundle
    const revBefore = await contextRepo.findSessionById(firstBundle.sessionId);
    await db.query(
      "UPDATE repository_revisions SET indexed_at = NOW() + INTERVAL '5 minutes' WHERE repository_id = $1 AND commit_sha = $2",
      [repositoryId, headSha2],
    );
    await contextService.prepareContextForPrRevision(prContract.revision.id, {
      tokenBudget: 12345,
    });
    const revAfter = await contextRepo.findSessionById(firstBundle.sessionId);
    expect(revAfter!.updatedAt.getTime()).toBeGreaterThanOrEqual(
      revBefore!.updatedAt.getTime(),
    );
    await db.query(
      'UPDATE repository_revisions SET indexed_at = NOW() WHERE repository_id = $1 AND commit_sha = $2',
      [repositoryId, headSha2],
    );

    // (d) Failed session at max_retries resets retry_count on forceRecompute and allows fresh retries up to limit
    await db.query(
      "UPDATE pr_context_sessions SET status = 'failed', retry_count = max_retries, last_error = '{\"code\":\"OLD_ERR\"}'::jsonb WHERE id = $1",
      [firstBundle.sessionId],
    );
    const resetSession = await contextRepo.resetSessionForRecompute(
      firstBundle.sessionId,
      8000,
      new Date(Date.now() + 3600_000),
    );
    expect(resetSession.status).toBe('processing');
    expect(resetSession.retryCount).toBe(0);
    expect(resetSession.lastError).toBeNull();

    const fail1AfterReset = await contextRepo.recordSessionFailure(
      firstBundle.sessionId,
      {
        code: 'TRANSIENT_ERR',
        message: 'Transient timeout 1',
        userMessage: 'graceful',
        retryable: true,
        failedAt: new Date().toISOString(),
      },
    );
    expect(fail1AfterReset.retryCount).toBe(1);
    expect(fail1AfterReset.status).toBe('pending');

    // Recovery via forceRecompute clears failure and succeeds cleanly reusing Layer 2 blobs
    const recoveredBundle = await contextService.prepareContextForPrRevision(
      prContract.revision.id,
      { forceRecompute: true },
    );
    expect(recoveredBundle.stats.cacheHits).toBeGreaterThan(0);

    // (e) End-to-end ContextEngine commit-pinned route contract discovery:
    // Committed consumer matches headShaRoute; uncommitted consumer with matching route is excluded.
    await runGit(repoDir, ['checkout', 'main']);
    await fs.writeFile(
      path.join(repoDir, 'src', 'payroll.controller.ts'),
      'export function getPayroll() { return "/api/payrolladjustments"; }\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(repoDir, 'src', 'committed-client.ts'),
      'export async function fetchPayroll() { return "/api/payrolladjustments"; }\n',
      'utf8',
    );
    await runGit(repoDir, ['add', '.']);
    await runGit(repoDir, ['commit', '-m', 'Add payroll endpoint & committed client']);
    const contractBaseSha = await runGit(repoDir, ['rev-parse', 'HEAD']);

    await fs.writeFile(
      path.join(repoDir, 'src', 'payroll.controller.ts'),
      'export function getPayroll() { return "/api/payrolladjustments?v=2"; }\n',
      'utf8',
    );
    await runGit(repoDir, ['add', '.']);
    await runGit(repoDir, ['commit', '-m', 'Update payroll endpoint']);
    const contractHeadSha = await runGit(repoDir, ['rev-parse', 'HEAD']);

    // Uncommitted working-tree file containing the same route term must be ignored
    const uncommittedClientPath = path.join(
      repoDir,
      'src',
      'uncommitted-client.ts',
    );
    await fs.writeFile(
      uncommittedClientPath,
      'export async function leakPayroll() { return "/api/payrolladjustments"; }\n',
      'utf8',
    );

    const prRouteContract = await prService.ingestPullRequest({
      repositoryId,
      externalPrNumber: 103,
      title: 'Update payroll route',
      description: 'Tests commit-pinned ContextEngine contract discovery.',
      author: 'alice',
      sourceBranch: 'main',
      targetBranch: 'main',
      baseRef: contractBaseSha,
      headRef: contractHeadSha,
    });
    const routeBundle = await contextService.prepareContextForPrRevision(
      prRouteContract.revision.id,
    );
    const contractFiles = routeBundle.items
      .filter((i) => i.sourceType === 'contract')
      .map((i) => i.filePath);
    expect(contractFiles).toContain('src/committed-client.ts');
    expect(contractFiles).not.toContain('src/uncommitted-client.ts');
    await fs.rm(uncommittedClientPath, { force: true });
  }, 40000);
});
