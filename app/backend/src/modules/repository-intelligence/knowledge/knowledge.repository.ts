import { Injectable } from '@nestjs/common';
import * as path from 'node:path';
import { DatabaseService } from '../../../infrastructure/database/database.service';
import {
  FileAnalysisResult,
  ReferenceKind,
  SymbolKind,
} from '../code-understanding/code-understanding.types';
import { RepositoryFileRecord } from '../repository-intelligence.types';
import {
  IndexedImportRecord,
  IndexedReferenceRecord,
  IndexedSymbolRecord,
  RevisionFreshnessStatus,
  TraversalEdge,
  TraversalResult,
} from './knowledge.types';

interface SymbolRow {
  id: string;
  repository_id: string;
  revision_id: string;
  file_id: string;
  file_path: string;
  name: string;
  kind: SymbolKind;
  container_name: string | null;
  start_line: number;
  end_line: number;
  analyzer: string;
}

interface ImportRow {
  id: string;
  repository_id: string;
  revision_id: string;
  source_file_id: string;
  source_file_path: string;
  import_source: string;
  specifiers: string[];
  line: number;
}

interface ReferenceRow {
  id: string;
  repository_id: string;
  revision_id: string;
  source_file_id: string;
  source_file_path: string;
  symbol_name: string;
  kind: ReferenceKind;
  line: number;
  target_file_path: string | null;
  target_symbol: string | null;
}

@Injectable()
export class KnowledgeRepository {
  constructor(private readonly database: DatabaseService) {}

  async getRevisionFreshness(
    repositoryId: string,
    commitSha: string,
  ): Promise<RevisionFreshnessStatus> {
    const res = await this.database.query<{
      indexed_at: Date | null;
      file_count: number;
    }>(
      `
      SELECT indexed_at, file_count
      FROM repository_revisions
      WHERE repository_id = $1 AND commit_sha = $2
      `,
      [repositoryId, commitSha],
    );

    if (!res.rows[0]) {
      return {
        repositoryId,
        commitSha,
        scanned: false,
        indexed: false,
        indexedAt: null,
        fileCount: 0,
      };
    }

    const row = res.rows[0];
    return {
      repositoryId,
      commitSha,
      scanned: true,
      indexed: row.indexed_at !== null,
      indexedAt: row.indexed_at ? new Date(row.indexed_at) : null,
      fileCount: Number(row.file_count),
    };
  }

  async getRevisionCounts(revisionId: string): Promise<{
    symbolCount: number;
    importCount: number;
    referenceCount: number;
  }> {
    const res = await this.database.query<{
      symbol_count: string;
      import_count: string;
      reference_count: string;
    }>(
      `
      SELECT
        (SELECT COUNT(*)::text FROM repository_symbols WHERE revision_id = $1) AS symbol_count,
        (SELECT COUNT(*)::text FROM repository_imports WHERE revision_id = $1) AS import_count,
        (SELECT COUNT(*)::text FROM repository_references WHERE revision_id = $1) AS reference_count
      `,
      [revisionId],
    );
    const row = res.rows[0];
    return {
      symbolCount: Number(row?.symbol_count ?? 0),
      importCount: Number(row?.import_count ?? 0),
      referenceCount: Number(row?.reference_count ?? 0),
    };
  }

  /**
   * Finds previously indexed repository_files rows in the same repository
   * with identical (file_path, content_hash) so unchanged files can be reused.
   */
  async findReusableFileMappings(
    repositoryId: string,
    currentRevisionId: string,
    files: RepositoryFileRecord[],
  ): Promise<Map<string, string>> {
    if (files.length === 0) {
      return new Map();
    }

    const res = await this.database.query<{
      file_path: string;
      content_hash: string;
      source_file_id: string;
    }>(
      `
      SELECT DISTINCT ON (rf.file_path, rf.content_hash)
        rf.file_path,
        rf.content_hash,
        rf.id AS source_file_id
      FROM repository_files rf
      INNER JOIN repository_revisions rrev ON rrev.id = rf.revision_id
      WHERE rf.repository_id = $1
        AND rf.revision_id <> $2
        AND rrev.indexed_at IS NOT NULL
      ORDER BY rf.file_path, rf.content_hash, rrev.indexed_at DESC
      `,
      [repositoryId, currentRevisionId],
    );

    const indexedLookup = new Map<string, string>();
    for (const row of res.rows) {
      indexedLookup.set(
        `${row.file_path}\0${row.content_hash}`,
        row.source_file_id,
      );
    }

    const reusable = new Map<string, string>();
    for (const file of files) {
      const sourceFileId = indexedLookup.get(
        `${file.filePath}\0${file.contentHash}`,
      );
      if (sourceFileId) {
        reusable.set(file.id, sourceFileId);
      }
    }
    return reusable;
  }

  async saveRevisionKnowledge(
    repositoryId: string,
    revisionId: string,
    reusableFileMappings: Map<string, string>,
    newlyAnalyzed: FileAnalysisResult[],
    fileIdByPath: Map<string, string>,
  ): Promise<{
    symbolCount: number;
    importCount: number;
    referenceCount: number;
  }> {
    const client = await this.database.getPool().connect();
    try {
      await client.query('BEGIN');

      await client.query(
        'DELETE FROM repository_symbols WHERE revision_id = $1',
        [revisionId],
      );
      await client.query(
        'DELETE FROM repository_imports WHERE revision_id = $1',
        [revisionId],
      );
      await client.query(
        'DELETE FROM repository_references WHERE revision_id = $1',
        [revisionId],
      );

      for (const [targetFileId, sourceFileId] of reusableFileMappings.entries()) {
        await client.query(
          `
          INSERT INTO repository_symbols (
            repository_id, revision_id, file_id, name, kind, container_name, start_line, end_line, analyzer
          )
          SELECT $1, $2, $3, name, kind, container_name, start_line, end_line, analyzer
          FROM repository_symbols
          WHERE file_id = $4
          `,
          [repositoryId, revisionId, targetFileId, sourceFileId],
        );

        await client.query(
          `
          INSERT INTO repository_imports (
            repository_id, revision_id, source_file_id, import_source, specifiers, line
          )
          SELECT $1, $2, $3, import_source, specifiers, line
          FROM repository_imports
          WHERE source_file_id = $4
          `,
          [repositoryId, revisionId, targetFileId, sourceFileId],
        );

        await client.query(
          `
          INSERT INTO repository_references (
            repository_id, revision_id, source_file_id, symbol_name, kind, line, target_file_path, target_symbol
          )
          SELECT $1, $2, $3, symbol_name, kind, line, target_file_path, target_symbol
          FROM repository_references
          WHERE source_file_id = $4
          `,
          [repositoryId, revisionId, targetFileId, sourceFileId],
        );
      }

      for (const analysis of newlyAnalyzed) {
        const fileId = fileIdByPath.get(analysis.filePath);
        if (!fileId) {
          continue;
        }

        for (const sym of analysis.symbols) {
          await client.query(
            `
            INSERT INTO repository_symbols (
              repository_id, revision_id, file_id, name, kind, container_name, start_line, end_line, analyzer
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            `,
            [
              repositoryId,
              revisionId,
              fileId,
              sym.name,
              sym.kind,
              sym.containerName ?? null,
              sym.startLine,
              sym.endLine,
              analysis.analyzer,
            ],
          );
        }

        for (const imp of analysis.imports) {
          await client.query(
            `
            INSERT INTO repository_imports (
              repository_id, revision_id, source_file_id, import_source, specifiers, line
            )
            VALUES ($1, $2, $3, $4, $5, $6)
            `,
            [
              repositoryId,
              revisionId,
              fileId,
              imp.source,
              imp.specifiers,
              imp.line,
            ],
          );
        }

        for (const ref of analysis.references) {
          await client.query(
            `
            INSERT INTO repository_references (
              repository_id, revision_id, source_file_id, symbol_name, kind, line, target_file_path, target_symbol
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            `,
            [
              repositoryId,
              revisionId,
              fileId,
              ref.symbolName,
              ref.kind,
              ref.line,
              ref.targetFilePath ?? null,
              ref.targetSymbol ?? null,
            ],
          );
        }
      }

      await client.query(
        'UPDATE repository_revisions SET indexed_at = NOW() WHERE id = $1',
        [revisionId],
      );

      await client.query('COMMIT');
      return this.getRevisionCounts(revisionId);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async searchSymbols(
    revisionId: string,
    query: string,
    kind?: SymbolKind,
    limit = 50,
  ): Promise<IndexedSymbolRecord[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const params: unknown[] = [revisionId, `%${query}%`];
    let kindClause = '';
    if (kind) {
      params.push(kind);
      kindClause = `AND rs.kind = $${params.length}`;
    }
    params.push(safeLimit);

    const res = await this.database.query<SymbolRow>(
      `
      SELECT rs.*, rf.file_path
      FROM repository_symbols rs
      INNER JOIN repository_files rf ON rf.id = rs.file_id
      WHERE rs.revision_id = $1
        AND rs.name ILIKE $2
        ${kindClause}
      ORDER BY (rs.name = $${params.length - (kind ? 2 : 1)}) DESC, rs.name ASC, rf.file_path ASC
      LIMIT $${params.length}
      `,
      params,
    );

    return res.rows.map((r) => ({
      id: r.id,
      repositoryId: r.repository_id,
      revisionId: r.revision_id,
      fileId: r.file_id,
      filePath: r.file_path,
      name: r.name,
      kind: r.kind,
      containerName: r.container_name,
      startLine: r.start_line,
      endLine: r.end_line,
      analyzer: r.analyzer,
    }));
  }

  async findSymbolsInFile(
    revisionId: string,
    filePath: string,
  ): Promise<IndexedSymbolRecord[]> {
    const res = await this.database.query<SymbolRow>(
      `
      SELECT rs.*, rf.file_path
      FROM repository_symbols rs
      INNER JOIN repository_files rf ON rf.id = rs.file_id
      WHERE rs.revision_id = $1
        AND rf.file_path = $2
      ORDER BY rs.start_line ASC, rs.name ASC
      `,
      [revisionId, filePath],
    );

    return res.rows.map((r) => ({
      id: r.id,
      repositoryId: r.repository_id,
      revisionId: r.revision_id,
      fileId: r.file_id,
      filePath: r.file_path,
      name: r.name,
      kind: r.kind,
      containerName: r.container_name,
      startLine: r.start_line,
      endLine: r.end_line,
      analyzer: r.analyzer,
    }));
  }

  async findCallers(
    revisionId: string,
    symbolName: string,
    limit = 100,
  ): Promise<IndexedReferenceRecord[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const res = await this.database.query<ReferenceRow>(
      `
      SELECT rr.*, rf.file_path AS source_file_path
      FROM repository_references rr
      INNER JOIN repository_files rf ON rf.id = rr.source_file_id
      WHERE rr.revision_id = $1
        AND (
          rr.symbol_name = $2
          OR rr.target_symbol = $2
          OR rr.symbol_name LIKE '%.' || $2
          OR rr.target_symbol LIKE '%.' || $2
        )
      ORDER BY rf.file_path ASC, rr.line ASC
      LIMIT $3
      `,
      [revisionId, symbolName, safeLimit],
    );

    return res.rows.map((r) => ({
      id: r.id,
      repositoryId: r.repository_id,
      revisionId: r.revision_id,
      sourceFileId: r.source_file_id,
      sourceFilePath: r.source_file_path,
      symbolName: r.symbol_name,
      kind: r.kind,
      line: r.line,
      targetFilePath: r.target_file_path,
      targetSymbol: r.target_symbol,
    }));
  }

  async findCallees(
    revisionId: string,
    filePath: string,
    limit = 100,
  ): Promise<{
    imports: IndexedImportRecord[];
    references: IndexedReferenceRecord[];
  }> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);

    const impRes = await this.database.query<ImportRow>(
      `
      SELECT ri.*, rf.file_path AS source_file_path
      FROM repository_imports ri
      INNER JOIN repository_files rf ON rf.id = ri.source_file_id
      WHERE ri.revision_id = $1 AND rf.file_path = $2
      ORDER BY ri.line ASC
      LIMIT $3
      `,
      [revisionId, filePath, safeLimit],
    );

    const refRes = await this.database.query<ReferenceRow>(
      `
      SELECT rr.*, rf.file_path AS source_file_path
      FROM repository_references rr
      INNER JOIN repository_files rf ON rf.id = rr.source_file_id
      WHERE rr.revision_id = $1 AND rf.file_path = $2
      ORDER BY rr.line ASC
      LIMIT $3
      `,
      [revisionId, filePath, safeLimit],
    );

    return {
      imports: impRes.rows.map((r) => ({
        id: r.id,
        repositoryId: r.repository_id,
        revisionId: r.revision_id,
        sourceFileId: r.source_file_id,
        sourceFilePath: r.source_file_path,
        importSource: r.import_source,
        specifiers: r.specifiers ?? [],
        line: r.line,
      })),
      references: refRes.rows.map((r) => ({
        id: r.id,
        repositoryId: r.repository_id,
        revisionId: r.revision_id,
        sourceFileId: r.source_file_id,
        sourceFilePath: r.source_file_path,
        symbolName: r.symbol_name,
        kind: r.kind,
        line: r.line,
        targetFilePath: r.target_file_path,
        targetSymbol: r.target_symbol,
      })),
    };
  }

  /**
   * Finds files at the given revision that import or semantically reference targetFilePath.
   */
  async findReverseDependents(
    revisionId: string,
    targetFilePath: string,
    limit = 100,
  ): Promise<{
    importingFiles: Array<{
      sourceFilePath: string;
      importSource: string;
      specifiers: string[];
      line: number;
    }>;
    referencingFiles: IndexedReferenceRecord[];
  }> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const allFilesRes = await this.database.query<{ file_path: string }>(
      'SELECT file_path FROM repository_files WHERE revision_id = $1',
      [revisionId],
    );
    const knownFiles = new Set(allFilesRes.rows.map((r) => r.file_path));

    const impRes = await this.database.query<ImportRow>(
      `
      SELECT ri.*, rf.file_path AS source_file_path
      FROM repository_imports ri
      INNER JOIN repository_files rf ON rf.id = ri.source_file_id
      WHERE ri.revision_id = $1
        AND rf.file_path <> $2
      ORDER BY rf.file_path ASC, ri.line ASC
      `,
      [revisionId, targetFilePath],
    );

    const importingFiles: Array<{
      sourceFilePath: string;
      importSource: string;
      specifiers: string[];
      line: number;
    }> = [];

    for (const row of impRes.rows) {
      const resolved = this.resolveRelativeImport(
        row.source_file_path,
        row.import_source,
        knownFiles,
      );
      if (resolved === targetFilePath) {
        importingFiles.push({
          sourceFilePath: row.source_file_path,
          importSource: row.import_source,
          specifiers: row.specifiers ?? [],
          line: row.line,
        });
        if (importingFiles.length >= safeLimit) {
          break;
        }
      }
    }

    const refRes = await this.database.query<ReferenceRow>(
      `
      SELECT rr.*, rf.file_path AS source_file_path
      FROM repository_references rr
      INNER JOIN repository_files rf ON rf.id = rr.source_file_id
      WHERE rr.revision_id = $1
        AND rr.target_file_path = $2
        AND rf.file_path <> $2
      ORDER BY rf.file_path ASC, rr.line ASC
      LIMIT $3
      `,
      [revisionId, targetFilePath, safeLimit],
    );

    const referencingFiles: IndexedReferenceRecord[] = refRes.rows.map((r) => ({
      id: r.id,
      repositoryId: r.repository_id,
      revisionId: r.revision_id,
      sourceFileId: r.source_file_id,
      sourceFilePath: r.source_file_path,
      symbolName: r.symbol_name,
      kind: r.kind,
      line: r.line,
      targetFilePath: r.target_file_path,
      targetSymbol: r.target_symbol,
    }));

    return { importingFiles, referencingFiles };
  }

  /**
   * Performs bounded breadth-first graph-like traversal over imports and references
   * starting from a file path within a repository revision.
   */
  async traverseRelatedFiles(
    revisionId: string,
    startFilePath: string,
    maxDepth = 2,
    maxNodes = 50,
  ): Promise<TraversalResult> {
    const boundedDepth = Math.min(Math.max(maxDepth, 1), 5);
    const boundedNodes = Math.min(Math.max(maxNodes, 1), 200);

    const allFilesRes = await this.database.query<{ file_path: string }>(
      'SELECT file_path FROM repository_files WHERE revision_id = $1',
      [revisionId],
    );
    const knownFiles = new Set(allFilesRes.rows.map((r) => r.file_path));

    const visited = new Map<string, number>();
    const edges: TraversalEdge[] = [];
    const queue: Array<{ filePath: string; depth: number }> = [
      { filePath: startFilePath, depth: 0 },
    ];
    visited.set(startFilePath, 0);

    while (queue.length > 0 && visited.size < boundedNodes) {
      const current = queue.shift()!;
      if (current.depth >= boundedDepth) {
        continue;
      }

      const { imports, references } = await this.findCallees(
        revisionId,
        current.filePath,
        100,
      );

      for (const imp of imports) {
        const resolved = this.resolveRelativeImport(
          current.filePath,
          imp.importSource,
          knownFiles,
        );
        if (resolved) {
          edges.push({
            fromFilePath: current.filePath,
            toFilePath: resolved,
            reason: 'import',
            symbolOrSource: imp.importSource,
            line: imp.line,
          });
          if (!visited.has(resolved) && visited.size < boundedNodes) {
            visited.set(resolved, current.depth + 1);
            queue.push({ filePath: resolved, depth: current.depth + 1 });
          }
        }
      }

      for (const ref of references) {
        if (ref.targetFilePath && knownFiles.has(ref.targetFilePath)) {
          edges.push({
            fromFilePath: current.filePath,
            toFilePath: ref.targetFilePath,
            reason: 'reference',
            symbolOrSource: ref.targetSymbol ?? ref.symbolName,
            line: ref.line,
          });
          if (!visited.has(ref.targetFilePath) && visited.size < boundedNodes) {
            visited.set(ref.targetFilePath, current.depth + 1);
            queue.push({
              filePath: ref.targetFilePath,
              depth: current.depth + 1,
            });
          }
        }
      }
    }

    return {
      startFilePath,
      maxDepth: boundedDepth,
      visitedFiles: Array.from(visited.entries()).map(([filePath, depth]) => ({
        filePath,
        depth,
      })),
      edges,
    };
  }

  private resolveRelativeImport(
    fromFile: string,
    importSource: string,
    knownFiles: Set<string>,
  ): string | null {
    if (!importSource.startsWith('.')) {
      return null;
    }
    const baseDir = path.posix.dirname(fromFile);
    const joined = path.posix.normalize(path.posix.join(baseDir, importSource));
    const candidates = [
      joined,
      `${joined}.ts`,
      `${joined}.tsx`,
      `${joined}.js`,
      `${joined}.py`,
      `${joined}/index.ts`,
      `${joined}/index.js`,
    ];
    for (const candidate of candidates) {
      if (knownFiles.has(candidate)) {
        return candidate;
      }
    }
    return null;
  }
}
