import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { GitService } from '../src/infrastructure/git/git.service';
import { hashContent } from '../src/modules/repository-intelligence/content-hasher';
import { RepositoryScannerService } from '../src/modules/repository-intelligence/repository-scanner.service';

const execFileAsync = promisify(execFile);

async function runGit(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd });
  return stdout.trim();
}

describe('GitService & RepositoryScannerService (real Git repository)', () => {
  let repoDir: string;
  let mainCommitSha: string;
  let featureCommitSha: string;
  const gitService = new GitService();
  const scanner = new RepositoryScannerService(gitService);

  beforeAll(async () => {
    repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pr-review-git-'));
    await runGit(repoDir, ['init', '-b', 'main']);
    await runGit(repoDir, ['config', 'user.email', 'test@example.com']);
    await runGit(repoDir, ['config', 'user.name', 'Test User']);

    await fs.writeFile(path.join(repoDir, '.gitignore'), 'ignored.log\n', 'utf8');
    await fs.writeFile(path.join(repoDir, 'ignored.log'), 'should-not-be-tracked', 'utf8');
    await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(repoDir, 'src', 'index.ts'),
      'export const v = 1;\n',
      'utf8',
    );
    await runGit(repoDir, ['add', '.']);
    await runGit(repoDir, ['commit', '-m', 'Initial commit']);
    mainCommitSha = await runGit(repoDir, ['rev-parse', 'HEAD']);

    await runGit(repoDir, ['checkout', '-b', 'feature/auth']);
    await fs.writeFile(
      path.join(repoDir, 'src', 'auth.ts'),
      'export function login() { return true; }\n',
      'utf8',
    );
    await runGit(repoDir, ['add', '.']);
    await runGit(repoDir, ['commit', '-m', 'Add auth module']);
    featureCommitSha = await runGit(repoDir, ['rev-parse', 'HEAD']);
  }, 15000);

  afterAll(async () => {
    await fs.rm(repoDir, { recursive: true, force: true });
  });

  it('lists branches and scans multi-commit/multi-branch tracked files with SHA-256 hashes', async () => {
    await expect(gitService.isGitRepository(repoDir)).resolves.toBe(true);
    await expect(gitService.isGitRepository(os.tmpdir())).resolves.toBe(false);

    const branches = await gitService.listBranches(repoDir);
    expect(branches).toEqual(expect.arrayContaining(['main', 'feature/auth']));

    const mainSnapshot = await scanner.scanAtRevision(repoDir, mainCommitSha);
    expect(mainSnapshot.revision.commitSha).toBe(mainCommitSha);
    expect(mainSnapshot.files.map((f) => f.filePath)).toEqual([
      '.gitignore',
      'src/index.ts',
    ]);
    expect(
      mainSnapshot.files.find((f) => f.filePath === 'ignored.log'),
    ).toBeUndefined();

    const indexFile = mainSnapshot.files.find((f) => f.filePath === 'src/index.ts');
    expect(indexFile?.extension).toBe('.ts');
    expect(indexFile?.contentHash).toBe(hashContent('export const v = 1;\n'));

    const featureSnapshot = await scanner.scanAtRevision(repoDir, 'feature/auth');
    expect(featureSnapshot.revision.commitSha).toBe(featureCommitSha);
    expect(featureSnapshot.files.map((f) => f.filePath)).toEqual([
      '.gitignore',
      'src/auth.ts',
      'src/index.ts',
    ]);
  });
});
