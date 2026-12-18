import { Module } from '@nestjs/common';
import { PrIntegrationModule } from '../pr-integration/pr-integration.module';
import { RepositoryIntelligenceModule } from '../repository-intelligence/repository-intelligence.module';
import { ContextBatchingService } from './context-batching.service';
import { ContextEngineController } from './context-engine.controller';
import { ContextEngineRepository } from './context-engine.repository';
import { ContextEngineService } from './context-engine.service';

@Module({
  imports: [RepositoryIntelligenceModule, PrIntegrationModule],
  controllers: [ContextEngineController],
  providers: [
    ContextBatchingService,
    ContextEngineRepository,
    ContextEngineService,
  ],
  exports: [ContextEngineService],
})
export class ContextEngineModule {}
