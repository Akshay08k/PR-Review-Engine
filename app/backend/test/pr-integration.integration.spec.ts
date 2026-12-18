import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/infrastructure/database/database.service';
import { MigrationService } from '../src/infrastructure/database/migration.service';
import { PrIntegrationService } from '../src/modules/pr-integration/pr-integration.service';
import { RepositoryIntelligenceService } from '../src/modules/repository-intelligence/repository-intelligence.service';

const execFileAsync = promisify(execFile);

async function runGit(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd });
  return stdout.trim();
}

describe('Phase 4 — PR Integration & Lifecycle (PostgreSQL + Git)', () => {
  let moduleRef: TestingModule;
  let db: DatabaseService;
  let repoService: RepositoryIntelligenceService;
  let prService: PrIntegrationService;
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

      repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pr-review-pr-int-'));
      await runGit(repoDir, ['init', '-b', 'main']);
      await runGit(repoDir, ['config', 'user.email', 'test@example.com']);
      await runGit(repoDir, ['config', 'user.name', 'Test User']);

      await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
      await fs.writeFile(
        path.join(repoDir, 'src', 'order.ts'),
        [
          'export class OrderService {',
          '  calculateTotal(amount: number): number {',
          '    return amount;',
          '  }',
          '  unchangedMethod(): string {',
          '    return "ok";',
          '  }',
          '}',
        ].join('\n'),
        'utf8',
      );
      await runGit(repoDir, ['add', '.']);
      await runGit(repoDir, ['commit', '-m', 'Base commit']);
      baseSha = await runGit(repoDir, ['rev-parse', 'HEAD']);

      await runGit(repoDir, ['checkout', '-b', 'feat/discount']);
      await fs.writeFile(
        path.join(repoDir, 'src', 'discount.ts'),
        'export function applyDiscount(amount: number): number { return amount * 0.9; }\n',
        'utf8',
      );
      await fs.writeFile(
        path.join(repoDir, 'src', 'order.ts'),
        [
          "import { applyDiscount } from './discount';",
          'export class OrderService {',
          '  calculateTotal(amount: number): number {',
          '    return applyDiscount(amount);',
          '  }',
          '  unchangedMethod(): string {',
          '    return "ok";',
          '  }',
          '}',
        ].join('\n'),
        'utf8',
      );
      await runGit(repoDir, ['add', '.']);
      await runGit(repoDir, ['commit', '-m', 'PR commit 1']);
      headSha1 = await runGit(repoDir, ['rev-parse', 'HEAD']);

      await fs.writeFile(
        path.join(repoDir, 'src', 'discount.ts'),
        'export function applyDiscount(amount: number): number { return amount * 0.85; }\n',
        'utf8',
      );
      await runGit(repoDir, ['add', '.']);
      await runGit(repoDir, ['commit', '-m', 'PR commit 2']);
      headSha2 = await runGit(repoDir, ['rev-parse', 'HEAD']);
    }
  }, 20000);

  afterAll(async () => {
    if (dbAvailable && repoDir) {
      await db.query('DELETE FROM repositories WHERE root_path = $1', [repoDir]);
      await fs.rm(repoDir, { recursive: true, force: true });
    }
    await moduleRef.close();
  });

  it('ingests PR webhooks, maps changed symbols, and supersedes older revisions on new commits', async () => {
    if (!dbAvailable) {
      return;
    }

    const repoName = `pr-int-${Date.now()}`;
    await repoService.registerRepository({
      name: repoName,
      rootPath: repoDir,
      defaultBranch: 'main',
    });

    // 1. Open PR via GitHub webhook at headSha1
    const openPayload = {
      action: 'opened',
      number: 42,
      repository: { name: repoName, full_name: `org/${repoName}` },
      pull_request: {
        title: 'Apply customer discount',
        body: 'Applies discount in OrderService',
        merged: false,
        user: { login: 'dev1' },
        head: { ref: 'feat/discount', sha: headSha1 },
        base: { ref: 'main', sha: baseSha },
      },
    };

    const opened = await prService.handleWebhook({
      provider: 'github',
      headers: { 'x-github-event': 'pull_request' },
      rawBody: Buffer.from(JSON.stringify(openPayload)),
      payload: openPayload,
    });

    expect(opened.ignored).toBe(false);
    const prId = opened.result!.pullRequest.id;
    expect(opened.result!.revision.lifecycleState).toBe('active');
    expect(opened.result!.revision.headCommitSha).toBe(headSha1);
    expect(opened.result!.changedFiles.map((f) => f.filePath)).toEqual([
      'src/discount.ts',
      'src/order.ts',
    ]);

    const orderDiff = opened.result!.changedFiles.find(
      (f) => f.filePath === 'src/order.ts',
    );
    expect(orderDiff?.changedSymbols).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'calculateTotal',
          kind: 'method',
        }),
      ]),
    );
    expect(
      orderDiff?.changedSymbols.some((s) => s.name === 'unchangedMethod'),
    ).toBe(false);

    // 2. Push new commit (synchronize) -> supersedes headSha1, activates headSha2
    const syncPayload = {
      ...openPayload,
      action: 'synchronize',
      pull_request: {
        ...openPayload.pull_request,
        head: { ref: 'feat/discount', sha: headSha2 },
      },
    };

    const synced = await prService.handleWebhook({
      provider: 'github',
      headers: { 'x-github-event': 'pull_request' },
      rawBody: Buffer.from(JSON.stringify(syncPayload)),
      payload: syncPayload,
    });

    expect(synced.result!.supersededRevisionCount).toBe(1);
    expect(synced.result!.revision.headCommitSha).toBe(headSha2);
    expect(synced.result!.revision.lifecycleState).toBe('active');

    const details = await prService.getPullRequestWithRevisions(prId);
    expect(details.revisions).toHaveLength(2);
    expect(details.revisions[0].lifecycleState).toBe('superseded');
    expect(details.revisions[1].lifecycleState).toBe('active');

    // 3. Merge PR -> status becomes merged and active revision closes
    const mergePayload = {
      ...syncPayload,
      action: 'closed',
      pull_request: {
        ...syncPayload.pull_request,
        merged: true,
      },
    };

    const merged = await prService.handleWebhook({
      provider: 'github',
      headers: { 'x-github-event': 'pull_request' },
      rawBody: Buffer.from(JSON.stringify(mergePayload)),
      payload: mergePayload,
    });
    expect(merged.result!.pullRequest.status).toBe('merged');
    expect(merged.result!.revision.lifecycleState).toBe('closed');
  }, 30000);
});
