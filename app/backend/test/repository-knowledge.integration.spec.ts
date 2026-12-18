import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/infrastructure/database/database.service';
import { MigrationService } from '../src/infrastructure/database/migration.service';
import { RepositoryKnowledgeService } from '../src/modules/repository-intelligence/knowledge/repository-knowledge.service';
import { RepositoryIntelligenceService } from '../src/modules/repository-intelligence/repository-intelligence.service';

const execFileAsync = promisify(execFile);

async function runGit(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd });
  return stdout.trim();
}

describe('Phase 3 — Repository Knowledge & Search (PostgreSQL + Git + ripgrep)', () => {
  let moduleRef: TestingModule;
  let db: DatabaseService;
  let repoService: RepositoryIntelligenceService;
  let knowledge: RepositoryKnowledgeService;
  let dbAvailable = false;
  let repoDir: string;
  let commit1: string;
  let commit2: string;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    db = moduleRef.get(DatabaseService);
    repoService = moduleRef.get(RepositoryIntelligenceService);
    knowledge = moduleRef.get(RepositoryKnowledgeService);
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

      repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pr-review-know-'));
      await runGit(repoDir, ['init', '-b', 'main']);
      await runGit(repoDir, ['config', 'user.email', 'test@example.com']);
      await runGit(repoDir, ['config', 'user.name', 'Test User']);

      await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
      await fs.writeFile(
        path.join(repoDir, 'src', 'logger.ts'),
        'export function logInfo(msg: string): void { console.log(msg); }\n',
        'utf8',
      );
      await fs.writeFile(
        path.join(repoDir, 'src', 'service.ts'),
        [
          "import { logInfo } from './logger';",
          'export class OrderService {',
          '  processOrder(id: string): void {',
          '    logInfo(id);',
          '  }',
          '}',
        ].join('\n'),
        'utf8',
      );
      await fs.writeFile(
        path.join(repoDir, 'src', 'controller.ts'),
        [
          "import { OrderService } from './service';",
          'export function handleRequest(id: string): void {',
          '  const svc = new OrderService();',
          '  svc.processOrder(id);',
          '}',
        ].join('\n'),
        'utf8',
      );

      await runGit(repoDir, ['add', '.']);
      await runGit(repoDir, ['commit', '-m', 'Initial 3-file app']);
      commit1 = await runGit(repoDir, ['rev-parse', 'HEAD']);

      // Commit 2: modify only src/service.ts; logger.ts and controller.ts remain unchanged
      await fs.writeFile(
        path.join(repoDir, 'src', 'service.ts'),
        [
          "import { logInfo } from './logger';",
          'export class OrderService {',
          '  processOrder(id: string): void {',
          '    logInfo(`order:${id}`);',
          '  }',
          '  cancelOrder(id: string): void {',
          '    logInfo(`cancel:${id}`);',
          '  }',
          '}',
        ].join('\n'),
        'utf8',
      );
      await runGit(repoDir, ['add', '.']);
      await runGit(repoDir, ['commit', '-m', 'Add cancelOrder to OrderService']);
      commit2 = await runGit(repoDir, ['rev-parse', 'HEAD']);
    }
  }, 20000);

  afterAll(async () => {
    if (dbAvailable && repoDir) {
      await db.query('DELETE FROM repositories WHERE root_path = $1', [repoDir]);
      await fs.rm(repoDir, { recursive: true, force: true });
    }
    await moduleRef.close();
  });

  it('indexes incrementally, validates freshness, and supports symbol, caller, traversal, and ripgrep queries', async () => {
    if (!dbAvailable) {
      return;
    }

    const repo = await repoService.registerRepository({
      name: 'knowledge-test-repo',
      rootPath: repoDir,
      defaultBranch: 'main',
    });

    // Freshness before indexing
    const beforeFreshness = await knowledge.checkFreshness(repo.id, commit1);
    expect(beforeFreshness.indexed).toBe(false);

    // 1. Initial index of Commit 1 (all 3 files parsed)
    const idx1 = await knowledge.indexRevision(repo.id, commit1);
    expect(idx1.alreadyIndexed).toBe(false);
    expect(idx1.totalFiles).toBe(3);
    expect(idx1.parsedFilesCount).toBe(3);
    expect(idx1.reusedFilesCount).toBe(0);
    expect(idx1.symbolCount).toBeGreaterThanOrEqual(4);

    // 2. Re-indexing Commit 1 detects freshness and skips parsing
    const idx1Repeat = await knowledge.indexRevision(repo.id, commit1);
    expect(idx1Repeat.alreadyIndexed).toBe(true);
    expect(idx1Repeat.parsedFilesCount).toBe(0);

    // 3. Incremental indexing of Commit 2 (only 1 changed file parsed, 2 reused)
    const idx2 = await knowledge.indexRevision(repo.id, commit2);
    expect(idx2.alreadyIndexed).toBe(false);
    expect(idx2.totalFiles).toBe(3);
    expect(idx2.parsedFilesCount).toBe(1);
    expect(idx2.reusedFilesCount).toBe(2);

    // 4. Indexed symbol search on Commit 2
    const symbols = await knowledge.searchSymbols(repo.id, commit2, 'cancelOrder');
    expect(symbols).toEqual([
      expect.objectContaining({
        name: 'cancelOrder',
        kind: 'method',
        filePath: 'src/service.ts',
        containerName: 'OrderService',
      }),
    ]);

    // 5. Caller & callee queries
    const callers = await knowledge.findCallers(repo.id, commit2, 'logInfo');
    expect(callers.length).toBeGreaterThanOrEqual(2);
    expect(callers.every((c) => c.sourceFilePath === 'src/service.ts')).toBe(true);

    const callees = await knowledge.findCallees(
      repo.id,
      commit2,
      'src/controller.ts',
    );
    expect(callees.imports).toEqual([
      expect.objectContaining({ importSource: './service' }),
    ]);

    // 6. Bounded graph-like traversal: controller.ts -> service.ts -> logger.ts
    const traversal = await knowledge.traverseRelatedFiles(
      repo.id,
      commit2,
      'src/controller.ts',
      2,
    );
    expect(traversal.visitedFiles).toEqual(
      expect.arrayContaining([
        { filePath: 'src/controller.ts', depth: 0 },
        { filePath: 'src/service.ts', depth: 1 },
        { filePath: 'src/logger.ts', depth: 2 },
      ]),
    );

    // 7. Fast ripgrep text search
    const textMatches = await knowledge.searchText(repo.id, {
      query: 'cancelOrder',
    });
    expect(textMatches).toEqual([
      expect.objectContaining({
        filePath: 'src/service.ts',
        line: 6,
      }),
    ]);
  }, 30000);
});
