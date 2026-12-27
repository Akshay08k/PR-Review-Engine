import { HttpStatus } from '@nestjs/common';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/infrastructure/database/database.service';
import { MigrationService } from '../src/infrastructure/database/migration.service';
import { AppError } from '../src/infrastructure/errors/app.error';
import { ContextEngineRepository } from '../src/modules/context-engine/context-engine.repository';
import { ContextEngineService } from '../src/modules/context-engine/context-engine.service';
import { ImpactAnalysisService } from '../src/modules/impact-analysis/impact-analysis.service';
import { PrIntegrationService } from '../src/modules/pr-integration/pr-integration.service';
import { RepositoryIntelligenceService } from '../src/modules/repository-intelligence/repository-intelligence.service';
import { ReviewOrchestratorService } from '../src/modules/review-workflow/review-orchestrator.service';

const execFileAsync = promisify(execFile);

async function runGit(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd });
  return stdout.trim();
}

describe('Phase 8 — End-to-End Review Workflow (PostgreSQL Jobs + All 4 Engines)', () => {
  let moduleRef: TestingModule;
  let db: DatabaseService;
  let repoService: RepositoryIntelligenceService;
  let prService: PrIntegrationService;
  let orchestrator: ReviewOrchestratorService;
  let impactAnalysis: ImpactAnalysisService;
  let contextEngine: ContextEngineService;
  let contextRepo: ContextEngineRepository;
  let dbAvailable = false;
  let repoDir: string;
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
    orchestrator = moduleRef.get(ReviewOrchestratorService);
    impactAnalysis = moduleRef.get(ImpactAnalysisService);
    contextEngine = moduleRef.get(ContextEngineService);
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

      repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pr-review-e2e-'));
      await runGit(repoDir, ['init', '-b', 'main']);
      await runGit(repoDir, ['config', 'user.email', 'test@example.com']);
      await runGit(repoDir, ['config', 'user.name', 'Test User']);

      await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
      await fs.mkdir(path.join(repoDir, 'test'), { recursive: true });

      await fs.writeFile(
        path.join(repoDir, 'src', 'pricing.ts'),
        'export function getRate(): number { return 0.1; }\n',
        'utf8',
      );
      await fs.writeFile(
        path.join(repoDir, 'src', 'orders.ts'),
        [
          "import { getRate } from './pricing';",
          'export function calcFee(amount: number): number { return amount * getRate(); }',
        ].join('\n'),
        'utf8',
      );
      await fs.writeFile(
        path.join(repoDir, 'test', 'pricing.spec.ts'),
        "import { getRate } from '../src/pricing';\nexport function testRate() { return getRate(); }\n",
        'utf8',
      );

      await runGit(repoDir, ['add', '.']);
      await runGit(repoDir, ['commit', '-m', 'Base commit']);
      baseSha = await runGit(repoDir, ['rev-parse', 'HEAD']);

      await runGit(repoDir, ['checkout', '-b', 'feat/rate-update']);
      await fs.writeFile(
        path.join(repoDir, 'src', 'pricing.ts'),
        'export function getRate(): number { return 0.15; }\n',
        'utf8',
      );
      await runGit(repoDir, ['add', '.']);
      await runGit(repoDir, ['commit', '-m', 'Increase rate to 15%']);
      headSha1 = await runGit(repoDir, ['rev-parse', 'HEAD']);

      await fs.writeFile(
        path.join(repoDir, 'src', 'pricing.ts'),
        'export function getRate(): number { return 0.2; }\n',
        'utf8',
      );
      await runGit(repoDir, ['add', '.']);
      await runGit(repoDir, ['commit', '-m', 'Increase rate to 20%']);
      headSha2 = await runGit(repoDir, ['rev-parse', 'HEAD']);
    }
  }, 25000);

  afterAll(async () => {
    if (dbAvailable && repoDir) {
      await db.query('DELETE FROM repositories WHERE root_path = $1', [repoDir]);
      await fs.rm(repoDir, { recursive: true, force: true });
    }
    await moduleRef.close();
  }, 20000);

  it('orchestrates all four engines via PostgreSQL jobs, handles partial failures, and retries transient errors', async () => {
    if (!dbAvailable) {
      return;
    }

    const repoName = `e2e-repo-${Date.now()}`;
    const repo = await repoService.registerRepository({
      name: repoName,
      rootPath: repoDir,
      defaultBranch: 'main',
    });

    // Clear any stale queued jobs from unrelated tests so claimNextJob picks ours deterministically
    await db.query("UPDATE review_jobs SET status = 'failed' WHERE status = 'queued'");

    // 1. Ingest PR via GitHub webhook and enqueue durable job
    const webhookPayload = {
      action: 'opened',
      number: 500,
      repository: { name: repoName, full_name: `acme/${repoName}` },
      pull_request: {
        title: 'Update pricing rate',
        body: 'Raises rate to 15%',
        merged: false,
        user: { login: 'dev' },
        head: { ref: 'feat/rate-update', sha: headSha1 },
        base: { ref: 'main', sha: baseSha },
      },
    };
    const prRes = await prService.handleWebhook({
      provider: 'github',
      headers: { 'x-github-event': 'pull_request' },
      rawBody: Buffer.from(JSON.stringify(webhookPayload)),
      payload: webhookPayload,
    });
    const revId1 = prRes.result!.revision.id;

    const job = await orchestrator.enqueueReview(revId1, {
      deterministicChecks: [
        {
          name: 'tsc-build',
          category: 'build',
          passed: true,
          summary: 'Build passed',
        },
        {
          name: 'unit-tests',
          category: 'test',
          passed: true,
          summary: 'Passed',
        },
      ],
    });
    expect(job.status).toBe('queued');

    const workerRes = await orchestrator.processNextJob('jest-worker-1');
    expect(workerRes.processed).toBe(true);
    expect(workerRes.job?.status).toBe('completed');
    expect(workerRes.review?.status).toBe('completed');
    expect(workerRes.review?.impactReport?.impactedItems.length).toBeGreaterThanOrEqual(
      1,
    );
    expect(workerRes.review?.score).toBeGreaterThanOrEqual(90);
    expect(workerRes.review?.recommendation).toBe('approve');

    const persisted = await orchestrator.getReviewByPrRevisionOrThrow(revId1);
    expect(persisted.id).toBe(workerRes.review?.id);

    const history = await contextRepo.listHistoryForRepository(repo.id, 10);
    expect(
      history.some((h) => h.summary.includes('Completed PR #500 review')),
    ).toBe(true);

    // Verify Phase 9 list & feedback persistence endpoints
    const repoPrs = await prService.listPullRequestsForRepository(repo.id);
    expect(repoPrs.length).toBeGreaterThanOrEqual(1);
    const repoRevs = await repoService.listRevisions(repo.id);
    expect(repoRevs.length).toBeGreaterThanOrEqual(1);

    const savedFeedback = await orchestrator.submitFeedback({
      prRevisionId: revId1,
      findingId: persisted.findings[0]?.id ?? 'finding-1',
      action: 'accepted',
      comment: 'Confirmed valid observation',
      reviewer: 'alice',
    });
    expect(savedFeedback.action).toBe('accepted');
    const feedbackList = await orchestrator.listFeedback(revId1);
    expect(feedbackList).toHaveLength(1);

    // 2. Partial failure: Impact Analysis throws -> review completes with status 'partial'
    const pr2 = await prService.ingestPullRequest({
      repositoryId: repo.id,
      externalPrNumber: 500,
      title: 'Update pricing rate',
      author: 'dev',
      sourceBranch: 'feat/rate-update',
      targetBranch: 'main',
      baseRef: baseSha,
      headRef: headSha2,
    });
    const revId2 = pr2.revision.id;

    const impactSpy = jest
      .spyOn(impactAnalysis, 'analyzePrRevision')
      .mockRejectedValueOnce(new Error('Simulated impact failure'));

    const partialReview = await orchestrator.executeReview(revId2);
    expect(partialReview.status).toBe('partial');
    expect(partialReview.impactReport).toBeNull();
    expect(partialReview.partialFailures).toEqual([
      expect.objectContaining({
        stage: 'impact_analysis',
        message: 'Simulated impact failure',
      }),
    ]);
    impactSpy.mockRestore();

    // 3. Transient retry then recovery on job queue
    const retryJob = await orchestrator.enqueueReview(revId2, {
      maxAttempts: 2,
    });

    const ctxSpy = jest
      .spyOn(contextEngine, 'prepareContextForPrRevision')
      .mockRejectedValueOnce(
        new AppError('Temporary DB hiccup', 'TRANSIENT_DB', HttpStatus.SERVICE_UNAVAILABLE),
      );

    const attempt1 = await orchestrator.processNextJob('jest-worker-2', 0);
    expect(attempt1.job?.id).toBe(retryJob.id);
    expect(attempt1.job?.status).toBe('queued');
    expect(attempt1.job?.attempts).toBe(1);
    expect(attempt1.job?.lastError?.retryable).toBe(true);
    ctxSpy.mockRestore();

    const attempt2 = await orchestrator.processNextJob('jest-worker-2', 0);
    expect(attempt2.job?.id).toBe(retryJob.id);
    expect(attempt2.job?.status).toBe('completed');
    expect(attempt2.job?.attempts).toBe(2);
    expect(attempt2.review?.status).toBe('completed');

    // 4. S2-Corrective: Automatic recomputation on existing review rerun vs retry skip
    const prepareSpy = jest.spyOn(contextEngine, 'prepareContextForPrRevision');
    await orchestrator.executeReview(revId2);
    expect(prepareSpy).toHaveBeenCalledWith(revId2, { forceRecompute: true });
    prepareSpy.mockRestore();

    // 5. S1-Score-Semantics: Persists NULL score when coverage < 45% threshold without altering legacy integer scores
    const unscoredReview = await orchestrator.executeReview(revId2);
    expect(unscoredReview.score).toBeNull();
    expect(unscoredReview.changeSummary.scoreSummary?.scoreStatus).toBe('not_scored');

    // Simulate historical row preserving integer score without scoreSummary.scoreStatus
    await db.query(
      "UPDATE pr_reviews SET score = 81, change_summary = change_summary - 'scoreSummary' WHERE pr_revision_id = $1",
      [revId1],
    );
    const historicalReview = await orchestrator.getReviewByPrRevisionOrThrow(revId1);
    expect(historicalReview.score).toBe(81);
    expect(historicalReview.changeSummary.scoreSummary).toBeUndefined();
  }, 45000);
});
