export interface AiReasoningRequest {
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  temperature?: number;
  responseFormat?: 'json_object' | 'text';
}

export interface AiReasoningResponse {
  provider: string;
  model: string;
  content: string;
}

export interface AiProviderAdapter {
  readonly providerName: string;
  isConfigured(): boolean;
  complete(request: AiReasoningRequest): Promise<AiReasoningResponse>;
}
