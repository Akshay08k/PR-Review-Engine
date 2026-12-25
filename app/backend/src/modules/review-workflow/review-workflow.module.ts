import { Module } from '@nestjs/common';
import { ContextEngineModule } from '../context-engine/context-engine.module';
import { DecisionEngineModule } from '../decision-engine/decision-engine.module';
import { FeedbackLearningModule } from '../feedback-learning/feedback-learning.module';
import { ImpactAnalysisModule } from '../impact-analysis/impact-analysis.module';
import { PrIntegrationModule } from '../pr-integration/pr-integration.module';
import { RepositoryIntelligenceModule } from '../repository-intelligence/repository-intelligence.module';
import { ReviewOrchestratorService } from './review-orchestrator.service';
import { ReviewWorkflowController } from './review-workflow.controller';
import { ReviewWorkflowRepository } from './review-workflow.repository';

@Module({
  imports: [
    RepositoryIntelligenceModule,
    PrIntegrationModule,
    ContextEngineModule,
    ImpactAnalysisModule,
    DecisionEngineModule,
    FeedbackLearningModule,
  ],
  controllers: [ReviewWorkflowController],
  providers: [ReviewWorkflowRepository, ReviewOrchestratorService],
  exports: [ReviewOrchestratorService, ReviewWorkflowRepository],
})
export class ReviewWorkflowModule {}
