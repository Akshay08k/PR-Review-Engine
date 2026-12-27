import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/infrastructure/database/database.service';
import { MigrationService } from '../src/infrastructure/database/migration.service';
import { FeedbackLearningService } from '../src/modules/feedback-learning/feedback-learning.service';
import { PrIntegrationService } from '../src/modules/pr-integration/pr-integration.service';
import { RepositoryIntelligenceService } from '../src/modules/repository-intelligence/repository-intelligence.service';
import { ReviewOrchestratorService } from '../src/modules/review-workflow/review-orchestrator.service';

const execFileAsync = promisify(execFile);

async function runGit(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd });
  return stdout.trim();
}

describe('Phase 10 — Feedback Analytics & Controlled Calibration (PostgreSQL + Git)', () => {
  let moduleRef: TestingModule;
  let db: DatabaseService;
  let repoService: RepositoryIntelligenceService;
  let prService: PrIntegrationService;
  let orchestrator: ReviewOrchestratorService;
  let feedbackLearning: FeedbackLearningService;
  let dbAvailable = false;
  let repoDir: string;
  let baseSha: string;
  let headShas: string[] = [];

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    db = moduleRef.get(DatabaseService);
    repoService = moduleRef.get(RepositoryIntelligenceService);
    prService = moduleRef.get(PrIntegrationService);
    orchestrator = moduleRef.get(ReviewOrchestratorService);
    feedbackLearning = moduleRef.get(FeedbackLearningService);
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

      repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pr-review-fb-'));
      await runGit(repoDir, ['init', '-b', 'main']);
      await runGit(repoDir, ['config', 'user.email', 'test@example.com']);
      await runGit(repoDir, ['config', 'user.name', 'Test User']);

      await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
      await fs.writeFile(
        path.join(repoDir, 'src', 'app.ts'),
        'export function run(): number { return 1; }\n',
        'utf8',
      );
      await runGit(repoDir, ['add', '.']);
      await runGit(repoDir, ['commit', '-m', 'Base commit']);
      baseSha = await runGit(repoDir, ['rev-parse', 'HEAD']);

      headShas = [];
      for (let i = 1; i <= 3; i++) {
        await runGit(repoDir, ['checkout', '-b', `feat/pr-${i}`, baseSha]);
        const lines = [
          'export function run(): number {',
          `  console.log("trace ${i}");`,
        ];
        if (i === 3) {
          lines.push('  const apiKey = "sk-1234567890abcdef123456";');
        }
        lines.push(`  return ${i};`, '}');
        await fs.writeFile(
          path.join(repoDir, 'src', 'app.ts'),
          lines.join('\n'),
          'utf8',
        );
        await runGit(repoDir, ['add', '.']);
        await runGit(repoDir, ['commit', '-m', `PR ${i}`]);
        headShas.push(await runGit(repoDir, ['rev-parse', 'HEAD']));
      }
    }
  }, 30000);

  afterAll(async () => {
    if (dbAvailable && repoDir) {
      await db.query('DELETE FROM repositories WHERE root_path = $1', [repoDir]);
      await fs.rm(repoDir, { recursive: true, force: true });
    }
    await moduleRef.close();
  }, 20000);

  it('analyzes rejected findings, applies controlled calibration, and preserves critical blockers', async () => {
    if (!dbAvailable) {
      return;
    }

    const repo = await repoService.registerRepository({
      name: `fb-repo-${Date.now()}`,
      rootPath: repoDir,
      defaultBranch: 'main',
    });

    const revIds: string[] = [];
    for (let i = 0; i < 3; i++) {
      const pr = await prService.ingestPullRequest({
        repositoryId: repo.id,
        externalPrNumber: i + 1,
        title: `PR ${i + 1}`,
        author: 'alice',
        sourceBranch: `feat/pr-${i + 1}`,
        targetBranch: 'main',
        baseRef: baseSha,
        headRef: headShas[i],
      });
      revIds.push(pr.revision.id);

      const review = await orchestrator.executeReview(pr.revision.id);
      const logFinding = review.findings.find((f) => f.id.startsWith('det-log:'));
      expect(logFinding).toBeDefined();

      await feedbackLearning.recordFeedback({
        prRevisionId: pr.revision.id,
        findingId: logFinding!.id,
        action: 'rejected',
        comment: 'CLI logs are expected in this repo',
        reviewer: 'lead-dev',
      });
    }

    // 1. Analyze feedback -> recommends suppressing noisy det-log
    const report = await feedbackLearning.analyzeRepositoryFeedback(repo.id, {
      minSamples: 3,
      rejectionThreshold: 0.6,
    });
    expect(report.totalReviews).toBe(3);
    expect(report.totalFeedback).toBe(3);
    expect(report.rejectionRate).toBe(1);
    expect(report.noisyRules).toEqual([
      expect.objectContaining({
        ruleKey: 'det-log',
        recommendedAction: 'suppress',
        sampleCount: 3,
      }),
    ]);

    // 2. Apply recommended calibration
    const applied = await feedbackLearning.applyRecommendedCalibrations(
      repo.id,
      { minSamples: 3, rejectionThreshold: 0.6 },
    );
    expect(applied).toHaveLength(1);
    expect(applied[0].ruleKey).toBe('det-log');

    // 3. Re-run PR #3 review: det-log is suppressed, critical det-secret blocker stays active!
    const calibratedReview = await orchestrator.executeReview(revIds[2]);
    expect(
      calibratedReview.findings.some((f) => f.id.startsWith('det-log:')),
    ).toBe(false);
    expect(
      calibratedReview.limitations.some((l) => l.includes('det-log')),
    ).toBe(true);
    expect(calibratedReview.blockerOverrideApplied).toBe(true);
    expect(calibratedReview.recommendation).toBe('request_changes');
    expect(
      calibratedReview.blockers.some((b) => b.id.startsWith('det-secret:')),
    ).toBe(true);

    // 4. Disable calibration -> det-log returns cleanly (reversible)
    await feedbackLearning.toggleCalibration(applied[0].id, false);
    const uncalibratedReview = await orchestrator.executeReview(revIds[2]);
    expect(
      uncalibratedReview.findings.some((f) => f.id.startsWith('det-log:')),
    ).toBe(true);

    // 5. S2-Corrective: End-to-end PostgreSQL AI feedback lifecycle & legacy bare 'ai' exclusion
    const contractFindingId = `ai:${headShas[2]}:caller_contract_tests:w0:0:src/app.ts`;
    const authFindingId = `ai:${headShas[2]}:impl_security_data:w0:0:src/app.ts`;
    const aiFindingsPayload = [
      {
        id: contractFindingId,
        dimension: 'logic_behavior',
        classification: 'potential_concern',
        severity: 'medium',
        confidence: 'medium',
        focusArea: 'caller_contract_compatibility',
        title: 'DTO payload mismatch across endpoint',
        description: 'Response key differs.',
        whyItMatters: 'Client break.',
        evidence: [{ sourceType: 'ai_caller_contract_tests', filePath: 'src/app.ts', startLine: 1, explanation: 'Mismatch' }],
        origin: 'ai_reasoned',
      },
      {
        id: authFindingId,
        dimension: 'technical_correctness',
        classification: 'potential_concern',
        severity: 'high',
        confidence: 'high',
        focusArea: 'security_authorization',
        title: 'Missing employee ownership check',
        description: 'Endpoint exposes other records.',
        whyItMatters: 'Unauthorized read.',
        evidence: [{ sourceType: 'ai_impl_security_data', filePath: 'src/app.ts', startLine: 1, explanation: 'No check' }],
        origin: 'ai_reasoned',
      },
    ];
    await db.query(
      'UPDATE pr_reviews SET findings = $2::jsonb WHERE pr_revision_id = $1',
      [revIds[2], JSON.stringify(aiFindingsPayload)],
    );

    const savedAiFeedback = await feedbackLearning.recordFeedback({
      prRevisionId: revIds[2],
      findingId: contractFindingId,
      action: 'rejected',
      comment: 'Intentional v2 DTO rename',
      reviewer: 'lead-dev',
    });
    expect(savedAiFeedback.ruleKey).toBe(
      'ai:caller_contract_tests:caller_contract_compatibility:contract_compatibility',
    );

    // Insert 3 legacy bare 'ai' feedback rows -> must NOT appear in noisyRules recommendations
    for (let k = 0; k < 3; k++) {
      await db.query(
        `
        INSERT INTO review_feedback (
          pr_revision_id, repository_id, finding_id, rule_key, dimension, severity, classification, action, comment, reviewer
        )
        VALUES ($1, $2, $3, 'ai', 'logic_behavior', 'medium', 'potential_concern', 'rejected', 'legacy row', 'legacy-user')
        ON CONFLICT (pr_revision_id, finding_id) DO NOTHING
        `,
        [revIds[k], repo.id, `ai:legacy:${k}:src/app.ts`],
      );
    }

    const aiReport = await feedbackLearning.analyzeRepositoryFeedback(repo.id, {
      minSamples: 1,
      rejectionThreshold: 0.6,
    });
    expect(aiReport.noisyRules.some((r) => r.ruleKey === 'ai')).toBe(false);
    expect(
      aiReport.noisyRules.some(
        (r) =>
          r.ruleKey ===
          'ai:caller_contract_tests:caller_contract_compatibility:contract_compatibility',
      ),
    ).toBe(true);

    const appliedAi = await feedbackLearning.applyRecommendedCalibrations(
      repo.id,
      { minSamples: 1, rejectionThreshold: 0.6 },
    );
    expect(appliedAi.some((c) => c.ruleKey === 'ai')).toBe(false);
    expect(
      appliedAi.some(
        (c) =>
          c.ruleKey ===
          'ai:caller_contract_tests:caller_contract_compatibility:contract_compatibility',
      ),
    ).toBe(true);

    const decisionSvc = moduleRef.get(
      (await import('../src/modules/decision-engine/decision-engine.service'))
        .DecisionEngineService,
    );
    const activeCalibrations = await feedbackLearning.listActiveCalibrations(
      repo.id,
    );
    expect(
      activeCalibrations.some(
        (c) =>
          c.ruleKey ===
          'ai:caller_contract_tests:caller_contract_compatibility:contract_compatibility',
      ),
    ).toBe(true);

    const calibratedResult = (
      decisionSvc as unknown as {
        applyCalibrations: (
          findings: unknown[],
          rules: typeof activeCalibrations,
        ) => { calibratedFindings: Array<{ id: string }> };
      }
    ).applyCalibrations(aiFindingsPayload, activeCalibrations);
    expect(
      calibratedResult.calibratedFindings.some(
        (f) => f.id === contractFindingId,
      ),
    ).toBe(false);
    expect(
      calibratedResult.calibratedFindings.some((f) => f.id === authFindingId),
    ).toBe(true);
  }, 60000);
});
