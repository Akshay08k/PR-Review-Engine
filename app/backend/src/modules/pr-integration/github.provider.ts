import { Injectable } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import {
  GitProviderAdapter,
  NormalizedPrEvent,
  PrWebhookAction,
} from './git-provider.types';

const githubPrWebhookSchema = z.object({
  action: z.enum(['opened', 'synchronize', 'reopened', 'edited', 'closed']),
  number: z.number().int().positive(),
  repository: z.object({
    name: z.string().min(1),
    full_name: z.string().min(1),
  }),
  pull_request: z.object({
    title: z.string().min(1),
    body: z.string().nullable().optional(),
    merged: z.boolean().optional(),
    user: z.object({
      login: z.string().min(1),
    }),
    head: z.object({
      ref: z.string().min(1),
      sha: z.string().min(7),
    }),
    base: z.object({
      ref: z.string().min(1),
      sha: z.string().min(7),
    }),
  }),
});

@Injectable()
export class GitHubProviderAdapter implements GitProviderAdapter {
  readonly providerName = 'github' as const;

  verifyWebhookSignature(
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>,
    secret: string,
  ): boolean {
    const sigHeader = this.getHeader(headers, 'x-hub-signature-256');
    if (!sigHeader || !sigHeader.startsWith('sha256=')) {
      return false;
    }

    const expected =
      'sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex');

    const actualBuf = Buffer.from(sigHeader, 'utf8');
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (actualBuf.length !== expectedBuf.length) {
      return false;
    }
    return timingSafeEqual(actualBuf, expectedBuf);
  }

  parsePullRequestWebhook(
    headers: Record<string, string | string[] | undefined>,
    payload: unknown,
  ): NormalizedPrEvent | null {
    const eventType = this.getHeader(headers, 'x-github-event');
    if (eventType !== 'pull_request') {
      return null;
    }

    const parsed = githubPrWebhookSchema.safeParse(payload);
    if (!parsed.success) {
      return null;
    }

    const data = parsed.data;
    const action: PrWebhookAction =
      data.action === 'closed' && data.pull_request.merged
        ? 'merged'
        : data.action;

    return {
      provider: 'github',
      action,
      repositoryName: data.repository.name,
      repositoryFullName: data.repository.full_name,
      externalPrNumber: data.number,
      title: data.pull_request.title,
      description: data.pull_request.body ?? '',
      author: data.pull_request.user.login,
      sourceBranch: data.pull_request.head.ref,
      targetBranch: data.pull_request.base.ref,
      baseCommitSha: data.pull_request.base.sha,
      headCommitSha: data.pull_request.head.sha,
    };
  }

  private getHeader(
    headers: Record<string, string | string[] | undefined>,
    name: string,
  ): string | undefined {
    const target = name.toLowerCase();
    for (const [key, val] of Object.entries(headers)) {
      if (key.toLowerCase() === target) {
        return Array.isArray(val) ? val[0] : val;
      }
    }
    return undefined;
  }
}
