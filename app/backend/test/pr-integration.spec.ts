import { createHmac } from 'node:crypto';
import { parseUnifiedDiff } from '../src/infrastructure/git/diff-parser';
import { GitHubProviderAdapter } from '../src/modules/pr-integration/github.provider';

describe('Phase 4 — Unified Diff Parser & GitHub Webhook Adapter', () => {
  it('parses added, modified, renamed, and deleted files with hunks', () => {
    const rawDiff = [
      'diff --git a/src/service.ts b/src/service.ts',
      'index 1111111..2222222 100644',
      '--- a/src/service.ts',
      '+++ b/src/service.ts',
      '@@ -2,3 +2,4 @@ export class Service {',
      '   run() {',
      '-    return 1;',
      '+    return 2;',
      '+    // updated',
      '   }',
      'diff --git a/src/new.ts b/src/new.ts',
      'new file mode 100644',
      'index 0000000..3333333',
      '--- /dev/null',
      '+++ b/src/new.ts',
      '@@ -0,0 +1,2 @@',
      '+export const x = 1;',
      '+export const y = 2;',
      'diff --git a/src/old.ts b/src/renamed.ts',
      'similarity index 90%',
      'rename from src/old.ts',
      'rename to src/renamed.ts',
      'diff --git a/src/dead.ts b/src/dead.ts',
      'deleted file mode 100644',
      'index 4444444..0000000',
      '--- a/src/dead.ts',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-export const dead = true;',
    ].join('\n');

    const diffs = parseUnifiedDiff(rawDiff);
    expect(diffs).toHaveLength(4);
    expect(diffs[0]).toEqual(
      expect.objectContaining({
        filePath: 'src/service.ts',
        changeType: 'modified',
        additions: 2,
        deletions: 1,
      }),
    );
    expect(diffs[0].hunks[0]).toEqual(
      expect.objectContaining({
        oldStart: 2,
        oldLines: 3,
        newStart: 2,
        newLines: 4,
      }),
    );
    expect(diffs[1]).toEqual(
      expect.objectContaining({
        filePath: 'src/new.ts',
        changeType: 'added',
        additions: 2,
      }),
    );
    expect(diffs[2]).toEqual(
      expect.objectContaining({
        filePath: 'src/renamed.ts',
        previousPath: 'src/old.ts',
        changeType: 'renamed',
      }),
    );
    expect(diffs[3]).toEqual(
      expect.objectContaining({
        filePath: 'src/dead.ts',
        changeType: 'deleted',
        deletions: 1,
      }),
    );
  });

  it('verifies GitHub HMAC-SHA256 webhook signature and normalizes pull_request payloads', () => {
    const adapter = new GitHubProviderAdapter();
    const secret = 'super-secret-key';
    const payload = {
      action: 'opened',
      number: 17,
      repository: { name: 'demo-repo', full_name: 'acme/demo-repo' },
      pull_request: {
        title: 'Add discount calculation',
        body: 'Implements tiered discount',
        merged: false,
        user: { login: 'alice' },
        head: { ref: 'feat/discount', sha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
        base: { ref: 'main', sha: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
      },
    };
    const rawBody = Buffer.from(JSON.stringify(payload), 'utf8');
    const signature =
      'sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex');

    expect(
      adapter.verifyWebhookSignature(
        rawBody,
        { 'x-hub-signature-256': signature },
        secret,
      ),
    ).toBe(true);
    expect(
      adapter.verifyWebhookSignature(
        rawBody,
        { 'x-hub-signature-256': 'sha256=deadbeef' },
        secret,
      ),
    ).toBe(false);

    const normalized = adapter.parsePullRequestWebhook(
      { 'x-github-event': 'pull_request' },
      payload,
    );
    expect(normalized).toEqual({
      provider: 'github',
      action: 'opened',
      repositoryName: 'demo-repo',
      repositoryFullName: 'acme/demo-repo',
      externalPrNumber: 17,
      title: 'Add discount calculation',
      description: 'Implements tiered discount',
      author: 'alice',
      sourceBranch: 'feat/discount',
      targetBranch: 'main',
      baseCommitSha: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      headCommitSha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    });

    expect(
      adapter.parsePullRequestWebhook({ 'x-github-event': 'push' }, payload),
    ).toBeNull();
  });
});
