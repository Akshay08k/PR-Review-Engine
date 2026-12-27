import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppEnv } from '../config/env.schema';
import { AppError } from '../errors/app.error';
import {
  AiProviderAdapter,
  AiReasoningRequest,
  AiReasoningResponse,
} from './ai-provider.types';

@Injectable()
export class OpenAiCompatibleAdapter implements AiProviderAdapter {
  readonly providerName = 'openai_compatible';

  constructor(private readonly config: ConfigService<AppEnv, true>) {}

  isConfigured(): boolean {
    const provider = this.config.get('AI_PROVIDER', { infer: true });
    const apiKey = this.config.get('AI_API_KEY', { infer: true });
    return provider === 'openai_compatible' && Boolean(apiKey);
  }

  async complete(request: AiReasoningRequest): Promise<AiReasoningResponse> {
    const baseUrl = (
      this.config.get('AI_BASE_URL', { infer: true }) ??
      'https://api.openai.com/v1'
    ).replace(/\/+$/, '');
    const apiKey = this.config.get('AI_API_KEY', { infer: true });
    const model =
      this.config.get('AI_MODEL', { infer: true }) ?? 'gpt-4o-mini';

    if (!apiKey) {
      throw new AppError(
        'AI API key is not configured',
        'AI_NOT_CONFIGURED',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const body: Record<string, unknown> = {
      model,
      temperature: request.temperature ?? 0.1,
      max_tokens: request.maxTokens ?? 1200,
      messages: [
        { role: 'system', content: request.systemPrompt },
        { role: 'user', content: request.userPrompt },
      ],
    };
    if (request.responseFormat === 'json_object') {
      body['response_format'] = { type: 'json_object' };
    }

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      if (res.status === 429) {
        throw new AppError(
          'AI provider rate limit exceeded (HTTP 429)',
          'AI_RATE_LIMITED',
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      throw new AppError(
        `AI provider request failed with status ${res.status}`,
        'AI_PROVIDER_ERROR',
        HttpStatus.BAD_GATEWAY,
      );
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content ?? '';

    return {
      provider: this.providerName,
      model,
      content,
    };
  }
}
