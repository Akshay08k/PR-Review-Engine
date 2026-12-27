import { HttpStatus, Injectable } from '@nestjs/common';
import { AppError } from '../../../infrastructure/errors/app.error';
import { GitService } from '../../../infrastructure/git/git.service';
import { CodeUnderstandingService } from '../code-understanding/code-understanding.service';
import { SymbolKind } from '../code-understanding/code-understanding.types';
import { RepositoryIntelligenceRepository } from '../repository-intelligence.repository';
import { RepositoryIntelligenceService } from '../repository-intelligence.service';
import {
  IndexedImportRecord,
  IndexedReferenceRecord,
  IndexedSymbolRecord,
  IndexRevisionResult,
  RevisionFreshnessStatus,
  TextSearchMatch,
  TraversalResult,
} from './knowledge.types';
import { KnowledgeRepository } from './knowledge.repository';
import {
  RipgrepSearchOptions,
  RipgrepSearchService,
} from './ripgrep-search.service';

@Injectable()
export class RepositoryKnowledgeService {
  constructor(
    private readonly repoService: RepositoryIntelligenceService,
    private readonly repoPersistence: RepositoryIntelligenceRepository,
    private readonly codeUnderstanding: CodeUnderstandingService,
    private readonly knowledgeRepo: KnowledgeRepository,
    private readonly ripgrep: RipgrepSearchService,
    private readonly git: GitService,
  ) {}

  /**
   * Incrementally indexes symbols, imports, and references for a repository revision.
   * Reuses previously indexed files whose content_hash has not changed.
   */
  async indexRevision(
    repositoryId: string,
    ref = 'HEAD',
  ): Promise<IndexRevisionResult> {
    const scanResult = await this.repoService.scanRepository(repositoryId, ref);
    const { repository, revision, files } = scanResult;

    const freshness = await this.knowledgeRepo.getRevisionFreshness(
      repository.id,
      revision.commitSha,
    );
    if (freshness.indexed) {
      const counts = await this.knowledgeRepo.getRevisionCounts(revision.id);
      return {
        repositoryId: repository.id,
        revisionId: revision.id,
        commitSha: revision.commitSha,
        alreadyIndexed: true,
        totalFiles: files.length,
        reusedFilesCount: files.length,
        parsedFilesCount: 0,
        ...counts,
      };
    }

    const reusableAll = await this.knowledgeRepo.findReusableFileMappings(
      repository.id,
      revision.id,
      files,
    );

    const csharpFiles = files.filter((f) => f.extension === '.cs');
    const anyCsharpChanged = csharpFiles.some((f) => !reusableAll.has(f.id));

    const reusableMappings = new Map<string, string>();
    const filesToParse: string[] = [];

    for (const file of files) {
      const isCsharp = file.extension === '.cs';
      if (isCsharp && anyCsharpChanged) {
        filesToParse.push(file.filePath);
        continue;
      }
      const sourceFileId = reusableAll.get(file.id);
      if (sourceFileId) {
        reusableMappings.set(file.id, sourceFileId);
      } else {
        filesToParse.push(file.filePath);
      }
    }

    const newlyAnalyzed =
      filesToParse.length > 0
        ? await this.codeUnderstanding.analyzeProjectFiles(
            repository.rootPath,
            filesToParse,
            async (filePath) => {
              const buf = await this.git.readFileAtRevision(
                repository.rootPath,
                revision.commitSha,
                filePath,
              );
              return buf.toString('utf8');
            },
          )
        : [];

    const fileIdByPath = new Map(files.map((f) => [f.filePath, f.id]));
    const counts = await this.knowledgeRepo.saveRevisionKnowledge(
      repository.id,
      revision.id,
      reusableMappings,
      newlyAnalyzed,
      fileIdByPath,
    );

    return {
      repositoryId: repository.id,
      revisionId: revision.id,
      commitSha: revision.commitSha,
      alreadyIndexed: false,
      totalFiles: files.length,
      reusedFilesCount: reusableMappings.size,
      parsedFilesCount: filesToParse.length,
      ...counts,
    };
  }

  async checkFreshness(
    repositoryId: string,
    commitSha: string,
  ): Promise<RevisionFreshnessStatus> {
    await this.repoService.getRepositoryOrThrow(repositoryId);
    return this.knowledgeRepo.getRevisionFreshness(repositoryId, commitSha);
  }

  async searchSymbols(
    repositoryId: string,
    commitSha: string,
    query: string,
    kind?: SymbolKind,
    limit?: number,
  ): Promise<IndexedSymbolRecord[]> {
    const revisionId = await this.requireIndexedRevisionId(
      repositoryId,
      commitSha,
    );
    return this.knowledgeRepo.searchSymbols(revisionId, query, kind, limit);
  }

  async findSymbolsInFile(
    repositoryId: string,
    commitSha: string,
    filePath: string,
  ): Promise<IndexedSymbolRecord[]> {
    await this.repoService.getRepositoryOrThrow(repositoryId);
    const rev = await this.repoPersistence.findRevision(repositoryId, commitSha);
    if (!rev) {
      return [];
    }
    return this.knowledgeRepo.findSymbolsInFile(rev.id, filePath);
  }

  async findCallers(
    repositoryId: string,
    commitSha: string,
    symbolName: string,
    limit?: number,
  ): Promise<IndexedReferenceRecord[]> {
    const revisionId = await this.requireIndexedRevisionId(
      repositoryId,
      commitSha,
    );
    return this.knowledgeRepo.findCallers(revisionId, symbolName, limit);
  }

  async findCallees(
    repositoryId: string,
    commitSha: string,
    filePath: string,
    limit?: number,
  ): Promise<{
    imports: IndexedImportRecord[];
    references: IndexedReferenceRecord[];
  }> {
    const revisionId = await this.requireIndexedRevisionId(
      repositoryId,
      commitSha,
    );
    return this.knowledgeRepo.findCallees(revisionId, filePath, limit);
  }

  async findReverseDependents(
    repositoryId: string,
    commitSha: string,
    targetFilePath: string,
    limit?: number,
  ): Promise<{
    importingFiles: Array<{
      sourceFilePath: string;
      importSource: string;
      specifiers: string[];
      line: number;
    }>;
    referencingFiles: IndexedReferenceRecord[];
  }> {
    const revisionId = await this.requireIndexedRevisionId(
      repositoryId,
      commitSha,
    );
    return this.knowledgeRepo.findReverseDependents(
      revisionId,
      targetFilePath,
      limit,
    );
  }

  async traverseRelatedFiles(
    repositoryId: string,
    commitSha: string,
    startFilePath: string,
    maxDepth?: number,
    maxNodes?: number,
  ): Promise<TraversalResult> {
    const revisionId = await this.requireIndexedRevisionId(
      repositoryId,
      commitSha,
    );
    return this.knowledgeRepo.traverseRelatedFiles(
      revisionId,
      startFilePath,
      maxDepth,
      maxNodes,
    );
  }

  async searchText(
    repositoryId: string,
    options: RipgrepSearchOptions,
  ): Promise<TextSearchMatch[]> {
    const repo = await this.repoService.getRepositoryOrThrow(repositoryId);
    if (options.commitSha) {
      return this.git.searchTextAtRevision(
        repo.rootPath,
        options.commitSha,
        options,
      );
    }
    return this.ripgrep.search(repo.rootPath, options);
  }

  private async requireIndexedRevisionId(
    repositoryId: string,
    commitSha: string,
  ): Promise<string> {
    await this.repoService.getRepositoryOrThrow(repositoryId);
    const rev = await this.repoPersistence.findRevision(repositoryId, commitSha);
    if (!rev) {
      throw new AppError(
        `Revision not found: ${commitSha}`,
        'REVISION_NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }
    return rev.id;
  }
}
