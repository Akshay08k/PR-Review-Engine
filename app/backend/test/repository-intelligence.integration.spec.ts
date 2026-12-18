import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/infrastructure/database/database.service';
import { MigrationService } from '../src/infrastructure/database/migration.service';
import { RepositoryIntelligenceService } from '../src/modules/repository-intelligence/repository-intelligence.service';

const execFileAsync = promisify(execFile);

async function runGit(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd });
  return stdout.trim();
}

describe('RepositoryIntelligenceModule (PostgreSQL + Git integration)', () => {
  let moduleRef: TestingModule;
  let db: DatabaseService;
  let service: RepositoryIntelligenceService;
  let dbAvailable = false;
  let repoDir: string;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    db = moduleRef.get(DatabaseService);
    service = moduleRef.get(RepositoryIntelligenceService);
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

      repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pr-review-ri-int-'));
      await runGit(repoDir, ['init', '-b', 'main']);
      await runGit(repoDir, ['config', 'user.email', 'test@example.com']);
      await runGit(repoDir, ['config', 'user.name', 'Test User']);
      await fs.writeFile(path.join(repoDir, 'README.md'), '# Sample\n', 'utf8');
      await fs.writeFile(path.join(repoDir, 'app.ts'), 'console.log(1);\n', 'utf8');
      await runGit(repoDir, ['add', '.']);
      await runGit(repoDir, ['commit', '-m', 'First commit']);
    }
  }, 20000);

  afterAll(async () => {
    if (dbAvailable && repoDir) {
      await db.query('DELETE FROM repositories WHERE root_path = $1', [repoDir]);
      await fs.rm(repoDir, { recursive: true, force: true });
    }
    await moduleRef.close();
  }, 20000);

  it('registers, scans, persists to PostgreSQL, and avoids duplicates on re-scan', async () => {
    if (!dbAvailable) {
      return;
    }

    const repo = await service.registerRepository({
      name: 'sample-repo',
      rootPath: repoDir,
      defaultBranch: 'main',
    });
    expect(repo.id).toBeDefined();

    const firstScan = await service.scanRepository(repo.id, 'HEAD');
    expect(firstScan.alreadyScanned).toBe(false);
    expect(firstScan.revision.fileCount).toBe(2);
    expect(firstScan.files.map((f) => f.filePath)).toEqual([
      'README.md',
      'app.ts',
    ]);

    const secondScan = await service.scanRepository(repo.id, 'HEAD');
    expect(secondScan.alreadyScanned).toBe(true);
    expect(secondScan.revision.id).toBe(firstScan.revision.id);

    const revCount = await db.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM repository_revisions WHERE repository_id = $1',
      [repo.id],
    );
    expect(Number(revCount.rows[0].count)).toBe(1);

    const fileCount = await db.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM repository_files WHERE revision_id = $1',
      [firstScan.revision.id],
    );
    expect(Number(fileCount.rows[0].count)).toBe(2);
  });
});
