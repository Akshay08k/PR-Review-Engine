import { Module } from '@nestjs/common';
import { ContextEngineModule } from '../context-engine/context-engine.module';
import { FeedbackLearningModule } from '../feedback-learning/feedback-learning.module';
import { ImpactAnalysisModule } from '../impact-analysis/impact-analysis.module';
import { PrIntegrationModule } from '../pr-integration/pr-integration.module';
import { RepositoryIntelligenceModule } from '../repository-intelligence/repository-intelligence.module';
import { BehavioralReasoningService } from './behavioral-reasoning.service';
import { ChangeUnderstandingService } from './change-understanding.service';
import { DecisionEngineController } from './decision-engine.controller';
import { DecisionEngineService } from './decision-engine.service';
import { FindingEvidenceVerifier } from './finding-evidence-verifier.service';

@Module({
  imports: [
    RepositoryIntelligenceModule,
    PrIntegrationModule,
    ContextEngineModule,
    ImpactAnalysisModule,
    FeedbackLearningModule,
  ],
  controllers: [DecisionEngineController],
  providers: [
    ChangeUnderstandingService,
    BehavioralReasoningService,
    FindingEvidenceVerifier,
    DecisionEngineService,
  ],
  exports: [
    ChangeUnderstandingService,
    BehavioralReasoningService,
    FindingEvidenceVerifier,
    DecisionEngineService,
  ],
})
export class DecisionEngineModule {}
