import { Module } from '@nestjs/common';
import { ContextEngineModule } from '../context-engine/context-engine.module';
import { PrIntegrationModule } from '../pr-integration/pr-integration.module';
import { FeedbackLearningController } from './feedback-learning.controller';
import { FeedbackLearningRepository } from './feedback-learning.repository';
import { FeedbackLearningService } from './feedback-learning.service';

@Module({
  imports: [PrIntegrationModule, ContextEngineModule],
  controllers: [FeedbackLearningController],
  providers: [FeedbackLearningRepository, FeedbackLearningService],
  exports: [FeedbackLearningService],
})
export class FeedbackLearningModule {}
