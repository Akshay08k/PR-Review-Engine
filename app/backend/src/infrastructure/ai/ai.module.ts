import { Global, Module } from '@nestjs/common';
import { AiService } from './ai.service';
import { OpenAiCompatibleAdapter } from './openai-compatible.adapter';

@Global()
@Module({
  providers: [OpenAiCompatibleAdapter, AiService],
  exports: [AiService],
})
export class AiModule {}
