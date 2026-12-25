import { z } from 'zod';
import { AiService } from '../src/infrastructure/ai/ai.service';
import { OpenAiCompatibleAdapter } from '../src/infrastructure/ai/openai-compatible.adapter';
import {
  assertSafeGitRef,
  assertSafeRepoRelativePath,
  assertSafeRepositoryRoot,
} from '../src/infrastructure/security/path-sanitizer';
import { redactSecrets } from '../src/infrastructure/security/secret-redactor';
import { SecurityAuditService } from '../src/infrastructure/security/security-audit.service';

describe('Phase 11 — Secret Redaction, Path/Git Sanitization & AI Egress Guard', () => {
  it('redacts API keys, GitHub tokens, AWS keys, Bearer tokens, private keys, and credentials', () => {
    const input = [
      'const openai = "sk-proj1234567890abcdef1234";',
      'const gh = "ghp_1234567890abcdefghij1234567890";',
      'const aws = "AKIA1234567890ABCDEF";',
      'const auth = "Bearer abcdefghijklmnop123456";',
      'const password = "super-secret-password-99";',
      '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\n-----END RSA PRIVATE KEY-----',
      'const safe = "hello world";',
    ].join('\n');

    const res = redactSecrets(input);
    expect(res.redactionCount).toBe(6);
    expect(res.kinds).toEqual(
      expect.arrayContaining([
        'API_KEY',
        'GITHUB_TOKEN',
        'AWS_ACCESS_KEY',
        'BEARER_TOKEN',
        'CREDENTIAL',
        'PRIVATE_KEY',
      ]),
    );
    expect(res.redactedText).not.toContain('sk-proj1234567890');
    expect(res.redactedText).not.toContain('ghp_1234567890');
    expect(res.redactedText).not.toContain('AKIA1234567890ABCDEF');
    expect(res.redactedText).not.toContain('super-secret-password-99');
    expect(res.redactedText).not.toContain('MIIEowIBAAKCAQEA');
    expect(res.redactedText).toContain('const safe = "hello world";');
  });

  it('rejects Git option injection and path traversal inputs', () => {
    expect(assertSafeGitRef('HEAD')).toBe('HEAD');
    expect(assertSafeGitRef('feat/security-1.0')).toBe('feat/security-1.0');
    expect(() => assertSafeGitRef('--upload-pack=/bin/sh')).toThrow();
    expect(() => assertSafeGitRef('-c core.pager=id')).toThrow();
    expect(() => assertSafeGitRef('main..HEAD')).toThrow();
    expect(() => assertSafeGitRef('main\0evil')).toThrow();

    expect(assertSafeRepoRelativePath('src/app/index.ts')).toBe(
      'src/app/index.ts',
    );
    expect(() => assertSafeRepoRelativePath('../../etc/passwd')).toThrow();
    expect(() => assertSafeRepoRelativePath('/etc/passwd')).toThrow();
    expect(() => assertSafeRepoRelativePath('C:\\Windows\\win.ini')).toThrow();

    const allowed = process.platform === 'win32' ? 'D:\\Projects' : '/repos';
    const validSub =
      process.platform === 'win32'
        ? 'D:\\Projects\\my-app'
        : '/repos/my-app';
    const outside =
      process.platform === 'win32' ? 'C:\\Secret\\repo' : '/etc/repo';

    expect(assertSafeRepositoryRoot(validSub, allowed)).toBeDefined();
    expect(() => assertSafeRepositoryRoot(outside, allowed)).toThrow(
      /ALLOWED_REPO_ROOTS/,
    );
  });

  it('redacts secrets before external AI egress and logs audit event', async () => {
    const completeMock = jest.fn().mockResolvedValue({
      provider: 'openai_compatible',
      model: 'gpt-test',
      content: '{"ok":true}',
    });
    const fakeAdapter = {
      providerName: 'openai_compatible',
      isConfigured: () => true,
      complete: completeMock,
    } as unknown as OpenAiCompatibleAdapter;

    const recordEventMock = jest.fn().mockResolvedValue(undefined);
    const fakeAudit = {
      recordEvent: recordEventMock,
    } as unknown as SecurityAuditService;

    const ai = new AiService(fakeAdapter, fakeAudit);
    const out = await ai.reasonStructured(
      {
        systemPrompt: 'Review safely',
        userPrompt: 'Diff line: const apiKey = "sk-1234567890abcdef123456";',
      },
      z.object({ ok: z.boolean() }),
    );

    expect(out?.data.ok).toBe(true);
    expect(completeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userPrompt: expect.not.stringContaining('sk-1234567890abcdef123456'),
      }),
    );
    expect(recordEventMock).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'ai_egress',
        outcome: 'redacted',
        metadata: expect.objectContaining({
          redactionCount: 2,
        }),
      }),
    );
  });
});
