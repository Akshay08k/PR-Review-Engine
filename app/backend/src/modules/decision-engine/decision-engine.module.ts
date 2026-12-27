import { Module } from '@nestjs/common';
import { ContextEngineModule } from '../context-engine/context-engine.module';
import { FeedbackLearningModule } from '../feedback-learning/feedback-learning.module';
import { ImpactAnalysisModule } from '../impact-analysis/impact-analysis.module';
import { BehavioralReasoningService } from './behavioral-reasoning.service';
import { ChangeUnderstandingService } from './change-understanding.service';
import { DecisionEngineController } from './decision-engine.controller';
import { DecisionEngineService } from './decision-engine.service';

@Module({
  imports: [ContextEngineModule, ImpactAnalysisModule, FeedbackLearningModule],
  controllers: [DecisionEngineController],
  providers: [
    ChangeUnderstandingService,
    BehavioralReasoningService,
    DecisionEngineService,
  ],
  exports: [
    ChangeUnderstandingService,
    BehavioralReasoningService,
    DecisionEngineService,
  ],
})
export class DecisionEngineModule {}
