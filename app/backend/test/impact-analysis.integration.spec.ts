import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/infrastructure/database/database.service';
import { MigrationService } from '../src/infrastructure/database/migration.service';
import { ImpactAnalysisService } from '../src/modules/impact-analysis/impact-analysis.service';
import { PrIntegrationService } from '../src/modules/pr-integration/pr-integration.service';
import { RepositoryIntelligenceService } from '../src/modules/repository-intelligence/repository-intelligence.service';

const execFileAsync = promisify(execFile);

async function runGit(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd });
  return stdout.trim();
}

describe('Phase 6 — Impact Analysis Integration (Multi-Module Repository)', () => {
  let moduleRef: TestingModule;
  let db: DatabaseService;
  let repoService: RepositoryIntelligenceService;
  let prService: PrIntegrationService;
  let impactService: ImpactAnalysisService;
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
    impactService = moduleRef.get(ImpactAnalysisService);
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

      repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pr-review-imp-'));
      await runGit(repoDir, ['init', '-b', 'main']);
      await runGit(repoDir, ['config', 'user.email', 'test@example.com']);
      await runGit(repoDir, ['config', 'user.name', 'Test User']);

      await fs.mkdir(path.join(repoDir, 'src', 'pricing'), { recursive: true });
      await fs.mkdir(path.join(repoDir, 'src', 'orders'), { recursive: true });
      await fs.mkdir(path.join(repoDir, 'src', 'api'), { recursive: true });
      await fs.mkdir(path.join(repoDir, 'src', 'logging'), { recursive: true });
      await fs.mkdir(path.join(repoDir, 'test'), { recursive: true });

      await fs.writeFile(
        path.join(repoDir, 'src', 'pricing', 'discount.ts'),
        'export function computeDiscount(total: number): number {\n  return total * 0.1;\n}\n',
        'utf8',
      );
      await fs.writeFile(
        path.join(repoDir, 'src', 'orders', 'order-service.ts'),
        [
          "import { computeDiscount } from '../pricing/discount';",
          'export function priceOrder(total: number): number {',
          '  return total - computeDiscount(total);',
          '}',
        ].join('\n'),
        'utf8',
      );
      await fs.writeFile(
        path.join(repoDir, 'src', 'api', 'checkout-controller.ts'),
        [
          "import { priceOrder } from '../orders/order-service';",
          'export function checkout(total: number): number {',
          '  return priceOrder(total);',
          '}',
        ].join('\n'),
        'utf8',
      );
      await fs.writeFile(
        path.join(repoDir, 'src', 'logging', 'health.ts'),
        'export function ping(): string { return "ok"; }\n',
        'utf8',
      );
      await fs.writeFile(
        path.join(repoDir, 'test', 'discount.spec.ts'),
        [
          "import { computeDiscount } from '../src/pricing/discount';",
          'export function testDiscount() { return computeDiscount(100); }',
        ].join('\n'),
        'utf8',
      );

      await runGit(repoDir, ['add', '.']);
      await runGit(repoDir, ['commit', '-m', 'Base multi-module repo']);
      baseSha = await runGit(repoDir, ['rev-parse', 'HEAD']);

      await runGit(repoDir, ['checkout', '-b', 'feat/discount-cap']);
      await fs.writeFile(
        path.join(repoDir, 'src', 'pricing', 'discount.ts'),
        'export function computeDiscount(total: number): number {\n  return Math.min(total * 0.15, 50);\n}\n',
        'utf8',
      );
      await runGit(repoDir, ['add', '.']);
      await runGit(repoDir, ['commit', '-m', 'Cap discount at 50']);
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

  it('identifies direct callers, transitive dependents, affected tests, and components via Repository Intelligence', async () => {
    if (!dbAvailable) {
      return;
    }

    const repo = await repoService.registerRepository({
      name: `imp-repo-${Date.now()}`,
      rootPath: repoDir,
      defaultBranch: 'main',
    });

    const pr = await prService.ingestPullRequest({
      repositoryId: repo.id,
      externalPrNumber: 205,
      title: 'Cap discount at 50',
      author: 'bob',
      sourceBranch: 'feat/discount-cap',
      targetBranch: 'main',
      baseRef: baseSha,
      headRef: headSha,
    });

    const report = await impactService.analyzePrRevision(pr.revision.id, {
      maxDepth: 2,
    });

    expect(report.changedFiles).toEqual(['src/pricing/discount.ts']);
    expect(report.changedSymbols).toContain('computeDiscount');

    const orderImpact = report.impactedItems.find(
      (i) => i.filePath === 'src/orders/order-service.ts',
    );
    expect(orderImpact).toBeDefined();
    expect(orderImpact?.impactLevel).toBe('high');
    expect(orderImpact?.distance).toBe(1);
    expect(orderImpact?.reasons).toEqual(
      expect.arrayContaining(['direct_caller', 'direct_dependent']),
    );
    expect(orderImpact?.evidence.length).toBeGreaterThanOrEqual(2);

    const apiImpact = report.impactedItems.find(
      (i) => i.filePath === 'src/api/checkout-controller.ts',
    );
    expect(apiImpact).toBeDefined();
    expect(apiImpact?.distance).toBe(2);
    expect(apiImpact?.reasons).toContain('transitive_dependent');
    expect(apiImpact!.impactScore).toBeLessThan(orderImpact!.impactScore);

    expect(report.impactedTests.map((t) => t.filePath)).toContain(
      'test/discount.spec.ts',
    );
    expect(report.affectedComponents).toEqual(
      expect.arrayContaining(['api', 'orders', 'pricing', 'test']),
    );
    expect(report.affectedComponents).not.toContain('logging');
    expect(
      report.impactedItems.some((i) => i.filePath === 'src/logging/health.ts'),
    ).toBe(false);
  }, 40000);
});
