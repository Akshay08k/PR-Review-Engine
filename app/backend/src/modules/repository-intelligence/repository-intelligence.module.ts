import { Module } from '@nestjs/common';
import { CodeUnderstandingService } from './code-understanding/code-understanding.service';
import { RoslynAnalyzer } from './code-understanding/roslyn.analyzer';
import { TreeSitterAnalyzer } from './code-understanding/tree-sitter.analyzer';
import { RepositoryIntelligenceController } from './repository-intelligence.controller';
import { RepositoryIntelligenceRepository } from './repository-intelligence.repository';
import { RepositoryIntelligenceService } from './repository-intelligence.service';
import { RepositoryScannerService } from './repository-scanner.service';

@Module({
  controllers: [RepositoryIntelligenceController],
  providers: [
    RepositoryIntelligenceRepository,
    RepositoryScannerService,
    RepositoryIntelligenceService,
    TreeSitterAnalyzer,
    RoslynAnalyzer,
    CodeUnderstandingService,
  ],
  exports: [RepositoryIntelligenceService, CodeUnderstandingService],
})
export class RepositoryIntelligenceModule {}
