import { Module } from '@nestjs/common';
import { PrIntegrationModule } from '../pr-integration/pr-integration.module';
import { RepositoryIntelligenceModule } from '../repository-intelligence/repository-intelligence.module';
import { ImpactAnalysisController } from './impact-analysis.controller';
import { ImpactAnalysisService } from './impact-analysis.service';

@Module({
  imports: [RepositoryIntelligenceModule, PrIntegrationModule],
  controllers: [ImpactAnalysisController],
  providers: [ImpactAnalysisService],
  exports: [ImpactAnalysisService],
})
export class ImpactAnalysisModule {}
