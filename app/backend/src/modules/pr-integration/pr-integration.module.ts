import { Module } from '@nestjs/common';
import { RepositoryIntelligenceModule } from '../repository-intelligence/repository-intelligence.module';
import { GitHubProviderAdapter } from './github.provider';
import { PrIntegrationController } from './pr-integration.controller';
import { PrIntegrationRepository } from './pr-integration.repository';
import { PrIntegrationService } from './pr-integration.service';
import { PrSymbolMapper } from './pr-symbol-mapper';

@Module({
  imports: [RepositoryIntelligenceModule],
  controllers: [PrIntegrationController],
  providers: [
    GitHubProviderAdapter,
    PrSymbolMapper,
    PrIntegrationRepository,
    PrIntegrationService,
  ],
  exports: [PrIntegrationService, PrIntegrationRepository],
})
export class PrIntegrationModule {}
