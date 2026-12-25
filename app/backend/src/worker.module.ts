import { Module } from '@nestjs/common';
import { ConfigModule } from './infrastructure/config/config.module';
import { DatabaseModule } from './infrastructure/database/database.module';
import { LoggingModule } from './infrastructure/logging/logging.module';
import { ErrorsModule } from './infrastructure/errors/errors.module';
import { GitModule } from './infrastructure/git/git.module';
import { AiModule } from './infrastructure/ai/ai.module';
import { JobsModule } from './infrastructure/jobs/jobs.module';
import { SecurityModule } from './infrastructure/security/security.module';
import { RepositoryIntelligenceModule } from './modules/repository-intelligence/repository-intelligence.module';
import { PrIntegrationModule } from './modules/pr-integration/pr-integration.module';
import { ContextEngineModule } from './modules/context-engine/context-engine.module';
import { ImpactAnalysisModule } from './modules/impact-analysis/impact-analysis.module';
import { DecisionEngineModule } from './modules/decision-engine/decision-engine.module';
import { FeedbackLearningModule } from './modules/feedback-learning/feedback-learning.module';
import { ReviewWorkflowModule } from './modules/review-workflow/review-workflow.module';
import { ReviewWorkerRunner } from './modules/review-workflow/review-worker.runner';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    LoggingModule,
    ErrorsModule,
    GitModule,
    AiModule,
    JobsModule,
    SecurityModule,
    RepositoryIntelligenceModule,
    PrIntegrationModule,
    ContextEngineModule,
    ImpactAnalysisModule,
    DecisionEngineModule,
    FeedbackLearningModule,
    ReviewWorkflowModule,
  ],
  providers: [ReviewWorkerRunner],
})
export class WorkerModule {}
