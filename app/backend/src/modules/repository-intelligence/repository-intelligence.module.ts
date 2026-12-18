import { Module } from '@nestjs/common';
import { CodeUnderstandingService } from './code-understanding/code-understanding.service';
import { RoslynAnalyzer } from './code-understanding/roslyn.analyzer';
import { TreeSitterAnalyzer } from './code-understanding/tree-sitter.analyzer';
import { KnowledgeRepository } from './knowledge/knowledge.repository';
import { RepositoryKnowledgeService } from './knowledge/repository-knowledge.service';
import { RipgrepSearchService } from './knowledge/ripgrep-search.service';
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
    KnowledgeRepository,
    RipgrepSearchService,
    RepositoryKnowledgeService,
  ],
  exports: [
    RepositoryIntelligenceService,
    CodeUnderstandingService,
    RepositoryKnowledgeService,
    RipgrepSearchService,
  ],
})
export class RepositoryIntelligenceModule {}
