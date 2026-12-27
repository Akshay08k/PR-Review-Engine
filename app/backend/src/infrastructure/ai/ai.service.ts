import { Injectable, Optional } from '@nestjs/common';
import { z } from 'zod';
import { redactSecrets } from '../security/secret-redactor';
import { SecurityAuditService } from '../security/security-audit.service';
import { AiProviderAdapter, AiReasoningRequest } from './ai-provider.types';
import { OpenAiCompatibleAdapter } from './openai-compatible.adapter';

@Injectable()
export class AiService {
  private readonly adapter: AiProviderAdapter;

  constructor(
    openAiCompatible: OpenAiCompatibleAdapter,
    @Optional() private readonly audit?: SecurityAuditService,
  ) {
    this.adapter = openAiCompatible;
  }

  isAvailable(): boolean {
    return this.adapter.isConfigured();
  }

  /**
   * Executes a structured reasoning request through the active provider-independent adapter,
   * redacting any detected secrets prior to external AI egress and validating JSON output.
   */
  async reasonStructured<T>(
    request: AiReasoningRequest,
    schema: z.ZodType<T>,
  ): Promise<{ provider: string; model: string; data: T } | null> {
    if (!this.adapter.isConfigured()) {
      return null;
    }

    const sysRedacted = redactSecrets(request.systemPrompt);
    const userRedacted = redactSecrets(request.userPrompt);
    const totalRedactions =
      sysRedacted.redactionCount + userRedacted.redactionCount;

    if (this.audit) {
      await this.audit.recordEvent({
        eventType: 'ai_egress',
        resourceType: 'ai_provider',
        resourceId: this.adapter.providerName,
        outcome: totalRedactions > 0 ? 'redacted' : 'allowed',
        metadata: {
          redactionCount: totalRedactions,
          redactedKinds: Array.from(
            new Set([...sysRedacted.kinds, ...userRedacted.kinds]),
          ),
        },
      });
    }

    const response = await this.adapter.complete({
      ...request,
      systemPrompt: sysRedacted.redactedText,
      userPrompt: userRedacted.redactedText,
    });
    const jsonText = this.extractJson(response.content);
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(jsonText);
    } catch {
      return null;
    }

    const parsed = schema.safeParse(parsedJson);
    if (!parsed.success) {
      return null;
    }

    return {
      provider: response.provider,
      model: response.model,
      data: parsed.data,
    };
  }

  private extractJson(raw: string): string {
    const trimmed = raw.trim();
    const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
    return fenceMatch ? fenceMatch[1].trim() : trimmed;
  }
}
