import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/infrastructure/database/database.service';
import { MigrationService } from '../src/infrastructure/database/migration.service';
import { DecisionEngineService } from '../src/modules/decision-engine/decision-engine.service';
import { FindingEvidenceVerifier } from '../src/modules/decision-engine/finding-evidence-verifier.service';
import { ReviewFinding } from '../src/modules/decision-engine/decision-engine.types';
import { PrIntegrationService } from '../src/modules/pr-integration/pr-integration.service';
import { RepositoryKnowledgeService } from '../src/modules/repository-intelligence/knowledge/repository-knowledge.service';
import { RepositoryIntelligenceService } from '../src/modules/repository-intelligence/repository-intelligence.service';
import { ReviewWorkflowRepository } from '../src/modules/review-workflow/review-workflow.repository';

const execFileAsync = promisify(execFile);

async function runGit(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd });
  return stdout.trim();
}

describe('Phase 7 — Decision Engine Integration (Context + Impact + Decision)', () => {
  let moduleRef: TestingModule;
  let db: DatabaseService;
  let repoService: RepositoryIntelligenceService;
  let prService: PrIntegrationService;
  let decisionEngine: DecisionEngineService;
  let dbAvailable = false;
  let repoDir: string;
  let baseSha: string;
  let headSha: string;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    db = moduleRef.get(DatabaseService);
    repoService = moduleRef.get(RepositoryIntelligenceService);
    prService = moduleRef.get(PrIntegrationService);
    decisionEngine = moduleRef.get(DecisionEngineService);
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

      repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pr-review-dec-'));
      await runGit(repoDir, ['init', '-b', 'main']);
      await runGit(repoDir, ['config', 'user.email', 'test@example.com']);
      await runGit(repoDir, ['config', 'user.name', 'Test User']);

      await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
      await fs.mkdir(path.join(repoDir, 'test'), { recursive: true });

      await fs.writeFile(
        path.join(repoDir, 'src', 'billing.ts'),
        'export function total(x: number): number { return x; }\n',
        'utf8',
      );
      await fs.writeFile(
        path.join(repoDir, 'test', 'billing.spec.ts'),
        'export function testTotal() { return 1; }\n',
        'utf8',
      );

      await runGit(repoDir, ['add', '.']);
      await runGit(repoDir, ['commit', '-m', 'Base commit']);
      baseSha = await runGit(repoDir, ['rev-parse', 'HEAD']);

      await runGit(repoDir, ['checkout', '-b', 'feat/tax']);
      await fs.writeFile(
        path.join(repoDir, 'src', 'billing.ts'),
        [
          'export function total(x: number): number {',
          '  console.log("debug total", x);',
          '  return x * 1.1;',
          '}',
        ].join('\n'),
        'utf8',
      );
      await runGit(repoDir, ['add', '.']);
      await runGit(repoDir, ['commit', '-m', 'Add tax multiplier']);
      headSha = await runGit(repoDir, ['rev-parse', 'HEAD']);
    }
  }, 25000);

  afterAll(async () => {
    if (dbAvailable && repoDir) {
      await db.query('DELETE FROM repositories WHERE root_path = $1', [repoDir]);
      await fs.rm(repoDir, { recursive: true, force: true });
    }
    await moduleRef.close();
  }, 20000);

  it('evaluates an ingested PR revision end-to-end and applies blocker override on failing tests', async () => {
    if (!dbAvailable) {
      return;
    }

    const repo = await repoService.registerRepository({
      name: `dec-repo-${Date.now()}`,
      rootPath: repoDir,
      defaultBranch: 'main',
    });

    const pr = await prService.ingestPullRequest({
      repositoryId: repo.id,
      externalPrNumber: 301,
      title: 'Add tax multiplier',
      description: 'Adds 10% tax to total()',
      author: 'carol',
      sourceBranch: 'feat/tax',
      targetBranch: 'main',
      baseRef: baseSha,
      headRef: headSha,
    });

    const cleanCheckReport = await decisionEngine.evaluatePrRevision(
      pr.revision.id,
      {
        deterministicChecks: [
          {
            name: 'jest',
            category: 'test',
            passed: true,
            summary: 'All tests passed',
          },
        ],
      },
    );

    expect(cleanCheckReport.changeSummary.changedFiles).toEqual([
      'src/billing.ts',
    ]);
    expect(cleanCheckReport.changeSummary.impactedTestsCount).toBeGreaterThanOrEqual(
      1,
    );
    expect(cleanCheckReport.blockerOverrideApplied).toBe(false);
    expect(
      cleanCheckReport.findings.some((f) =>
        f.title.includes('console.log'),
      ),
    ).toBe(true);

    const failingTestReport = await decisionEngine.evaluatePrRevision(
      pr.revision.id,
      {
        deterministicChecks: [
          {
            name: 'jest',
            category: 'test',
            passed: false,
            summary: 'billing.spec.ts failed expected 100 got 110',
            filePath: 'test/billing.spec.ts',
            line: 1,
          },
        ],
      },
    );

    expect(failingTestReport.blockerOverrideApplied).toBe(true);
    expect(failingTestReport.recommendation).toBe('request_changes');
    expect(failingTestReport.blockers).toEqual([
      expect.objectContaining({
        dimension: 'test_confidence',
        classification: 'confirmed_finding',
        severity: 'critical',
      }),
    ]);

    // A5 Adversarial Verification Integration Check against real Git repo + PostgreSQL knowledge index + pr_reviews
    const knowledge = moduleRef.get(RepositoryKnowledgeService);
    const verifier = moduleRef.get(FindingEvidenceVerifier);
    const reviewRepo = moduleRef.get(ReviewWorkflowRepository);
    await knowledge.indexRevision(repo.id, headSha);

    const adversarialCandidates: ReviewFinding[] = [
      {
        id: 'adv-line',
        dimension: 'logic_behavior',
        classification: 'potential_concern',
        severity: 'critical',
        confidence: 'high',
        title: 'Adversarial out-of-bounds line finding',
        description: 'Claims line 500 fails.',
        whyItMatters: 'Fake line.',
        evidence: [
          {
            sourceType: 'ai_impl_security_data',
            filePath: 'src/billing.ts',
            startLine: 500,
            explanation: 'Nonexistent line',
          },
        ],
        origin: 'ai_reasoned',
      },
      {
        id: 'adv-snippet',
        dimension: 'technical_correctness',
        classification: 'potential_concern',
        severity: 'high',
        confidence: 'high',
        title: 'Adversarial fabricated snippet finding',
        description: 'Claims eval() call.',
        whyItMatters: 'Fake snippet.',
        evidence: [
          {
            sourceType: 'ai_impl_security_data',
            filePath: 'src/billing.ts',
            startLine: 2,
            snippet: 'eval(userInput);',
            explanation: 'Fake snippet',
          },
        ],
        origin: 'ai_reasoned',
      },
      {
        id: 'adv-symbol',
        dimension: 'logic_behavior',
        classification: 'potential_concern',
        severity: 'high',
        confidence: 'high',
        title: 'Adversarial nonexistent symbol finding',
        description: 'Claims applyDiscount throws.',
        whyItMatters: 'Fake symbol.',
        evidence: [
          {
            sourceType: 'ai_impl_security_data',
            filePath: 'src/billing.ts',
            startLine: 3,
            symbolName: 'applyDiscount',
            explanation: 'Fake symbol',
          },
        ],
        origin: 'ai_reasoned',
      },
      {
        id: 'real-critical',
        dimension: 'logic_behavior',
        classification: 'potential_concern',
        severity: 'critical',
        confidence: 'high',
        title: 'Verified unrounded tax multiplication risk',
        description: 'Floating point multiplication may produce precision drift.',
        whyItMatters: 'Billing rounding issue.',
        evidence: [
          {
            sourceType: 'ai_impl_security_data',
            filePath: 'src/billing.ts',
            startLine: 3,
            snippet: 'return x * 1.1;',
            symbolName: 'total',
            explanation: 'Verified directly in total()',
          },
        ],
        origin: 'ai_reasoned',
      },
    ];

    const verified = await verifier.verifyFindings({
      findings: adversarialCandidates,
      contextBundle: {
        sessionId: 'sess-int-a5',
        prRevisionId: pr.revision.id,
        repositoryId: repo.id,
        headCommitSha: headSha,
        contextQuality: 'limited',
        limitations: [],
        items: [],
        checkpoints: [],
        stats: {
          totalTokens: 0,
          tokenBudget: 24000,
          droppedItemsCount: 0,
          batchCount: 0,
          cacheHits: 0,
          cacheMisses: 0,
        },
      },
      baseCommitSha: baseSha,
    });

    expect(verified.metrics.rejectedCount).toBe(3);
    expect(verified.metrics.verifiedCount).toBe(1);
    expect(verified.metrics.promotedCriticalCount).toBe(1);
    expect(verified.findings).toHaveLength(1);
    expect(verified.findings[0].classification).toBe('confirmed_finding');

    const persisted = await reviewRepo.upsertReview({
      prRevisionId: pr.revision.id,
      repositoryId: repo.id,
      headCommitSha: headSha,
      status: 'completed',
      contextSessionId: null,
      contextQuality: 'limited',
      score: 50,
      recommendation: 'request_changes',
      blockerOverrideApplied: true,
      changeSummary: {
        changedFilesCount: 1,
        changedFiles: ['src/billing.ts'],
        contextQuality: 'limited',
        affectedComponents: ['src'],
        impactedFilesCount: 0,
        impactedTestsCount: 0,
        evidenceCalibration: verified.metrics,
      },
      impactReport: null,
      dimensionAssessments: failingTestReport.dimensionAssessments,
      findings: verified.findings,
      blockers: verified.findings,
      limitations: verified.verificationLimitations,
      partialFailures: [],
      aiUsed: true,
    });

    const persistedTitles = persisted.findings.map((f) => f.title);
    expect(persistedTitles).toEqual([
      'Verified unrounded tax multiplication risk',
    ]);

    // Verify S1 scoring normalization + nullable score end-to-end with ingested PostgreSQL revision & DecisionEngineService
    const evaluatedNoExec = await decisionEngine.evaluatePrRevision(
      pr.revision.id,
      { deterministicChecks: [] },
    );
    expect(evaluatedNoExec.score).toBeNull();
    expect(evaluatedNoExec.scoreSummary?.scoreStatus).toBe('not_scored');
    expect(evaluatedNoExec.recommendation).toBe('needs_review');
  }, 40000);
});
