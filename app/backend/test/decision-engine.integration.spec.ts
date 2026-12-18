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
import { PrIntegrationService } from '../src/modules/pr-integration/pr-integration.service';
import { RepositoryIntelligenceService } from '../src/modules/repository-intelligence/repository-intelligence.service';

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
  }, 40000);
});
