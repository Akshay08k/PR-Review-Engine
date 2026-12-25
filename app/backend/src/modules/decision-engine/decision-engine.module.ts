import { Module } from '@nestjs/common';
import { ContextEngineModule } from '../context-engine/context-engine.module';
import { FeedbackLearningModule } from '../feedback-learning/feedback-learning.module';
import { ImpactAnalysisModule } from '../impact-analysis/impact-analysis.module';
import { DecisionEngineController } from './decision-engine.controller';
import { DecisionEngineService } from './decision-engine.service';

@Module({
  imports: [ContextEngineModule, ImpactAnalysisModule, FeedbackLearningModule],
  controllers: [DecisionEngineController],
  providers: [DecisionEngineService],
  exports: [DecisionEngineService],
})
export class DecisionEngineModule {}
