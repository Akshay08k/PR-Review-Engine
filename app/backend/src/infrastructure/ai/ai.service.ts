import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AiProviderAdapter, AiReasoningRequest } from './ai-provider.types';
import { OpenAiCompatibleAdapter } from './openai-compatible.adapter';

@Injectable()
export class AiService {
  private readonly adapter: AiProviderAdapter;

  constructor(openAiCompatible: OpenAiCompatibleAdapter) {
    this.adapter = openAiCompatible;
  }

  isAvailable(): boolean {
    return this.adapter.isConfigured();
  }

  /**
   * Executes a structured reasoning request through the active provider-independent adapter
   * and validates JSON output against the supplied Zod schema.
   */
  async reasonStructured<T>(
    request: AiReasoningRequest,
    schema: z.ZodType<T>,
  ): Promise<{ provider: string; model: string; data: T } | null> {
    if (!this.adapter.isConfigured()) {
      return null;
    }

    const response = await this.adapter.complete(request);
    const jsonText = this.extractJson(response.content);
    const parsed = schema.safeParse(JSON.parse(jsonText));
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
