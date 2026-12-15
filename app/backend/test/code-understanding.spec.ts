import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { CodeUnderstandingService } from '../src/modules/repository-intelligence/code-understanding/code-understanding.service';
import { detectLanguage } from '../src/modules/repository-intelligence/code-understanding/language-detector';
import { RoslynAnalyzer } from '../src/modules/repository-intelligence/code-understanding/roslyn.analyzer';
import { TreeSitterAnalyzer } from '../src/modules/repository-intelligence/code-understanding/tree-sitter.analyzer';

describe('Phase 2 — Code Understanding (Tree-sitter + Roslyn)', () => {
  const treeSitter = new TreeSitterAnalyzer();
  const roslyn = new RoslynAnalyzer();
  const service = new CodeUnderstandingService(treeSitter, roslyn);

  it('detects languages from file extensions and shebang signals', () => {
    expect(detectLanguage('src/app.ts')).toBe('typescript');
    expect(detectLanguage('src/App.tsx')).toBe('tsx');
    expect(detectLanguage('src/index.mjs')).toBe('javascript');
    expect(detectLanguage('src/OrderService.cs')).toBe('csharp');
    expect(detectLanguage('scripts/run.py')).toBe('python');
    expect(detectLanguage('cmd/main.go')).toBe('go');
    expect(detectLanguage('src/lib.rs')).toBe('rust');
    expect(detectLanguage('src/Main.java')).toBe('java');
    expect(detectLanguage('bin/tool', '#!/usr/bin/env python3\nprint(1)\n')).toBe(
      'python',
    );
    expect(detectLanguage('README.md')).toBe('unknown');
  });

  it('parses TypeScript with Tree-sitter and extracts symbols, imports, and references', async () => {
    const code = [
      "import { Logger } from './logger';",
      '',
      'export interface OrderInput {',
      '  id: string;',
      '}',
      '',
      'export class OrderService {',
      '  createOrder(input: OrderInput): string {',
      '    Logger.info(input.id);',
      '    return helper(input.id);',
      '  }',
      '}',
      '',
      'function helper(id: string): string {',
      '  return id;',
      '}',
    ].join('\n');

    const result = await service.analyzeFile('src/order.service.ts', code);
    expect(result.analyzer).toBe('tree-sitter');
    expect(result.language).toBe('typescript');

    expect(result.imports).toEqual([
      expect.objectContaining({
        source: './logger',
        specifiers: expect.arrayContaining(['Logger']),
        line: 1,
      }),
    ]);

    expect(result.symbols).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'OrderInput',
          kind: 'interface',
          startLine: 3,
        }),
        expect.objectContaining({
          name: 'OrderService',
          kind: 'class',
          startLine: 7,
        }),
        expect.objectContaining({
          name: 'createOrder',
          kind: 'method',
          containerName: 'OrderService',
          startLine: 8,
        }),
        expect.objectContaining({
          name: 'helper',
          kind: 'function',
          startLine: 14,
        }),
      ]),
    );

    expect(result.references).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          symbolName: 'Logger.info',
          kind: 'call',
          line: 9,
        }),
        expect.objectContaining({
          symbolName: 'helper',
          kind: 'call',
          line: 10,
        }),
        expect.objectContaining({
          symbolName: 'OrderInput',
          kind: 'type',
          line: 8,
        }),
      ]),
    );
  });

  it('parses Python with Tree-sitter and extracts symbols, imports, and calls', async () => {
    const code = [
      'from pathlib import Path',
      '',
      'class Scanner:',
      '    def scan(self, root: str) -> None:',
      '        p = Path(root)',
      '        print(p)',
    ].join('\n');

    const result = await service.analyzeFile('scanner.py', code);
    expect(result.analyzer).toBe('tree-sitter');
    expect(result.language).toBe('python');
    expect(result.imports[0]).toEqual(
      expect.objectContaining({
        source: 'pathlib',
        line: 1,
      }),
    );
    expect(result.symbols).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Scanner', kind: 'class' }),
        expect.objectContaining({
          name: 'scan',
          kind: 'function',
          containerName: 'Scanner',
        }),
      ]),
    );
    expect(result.references).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ symbolName: 'Path', kind: 'call' }),
        expect.objectContaining({ symbolName: 'print', kind: 'call' }),
      ]),
    );
  });

  it('resolves C# semantic symbols and cross-file references with Roslyn', async () => {
    const available = await roslyn.isAvailable();
    expect(available).toBe(true);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pr-review-roslyn-'));
    try {
      await fs.writeFile(
        path.join(tmpDir, 'OrderRepository.cs'),
        [
          'namespace App.Orders;',
          '',
          'public class OrderRepository',
          '{',
          '    public void Save(string orderId)',
          '    {',
          '    }',
          '}',
        ].join('\n'),
        'utf8',
      );

      await fs.writeFile(
        path.join(tmpDir, 'OrderService.cs'),
        [
          'using System;',
          '',
          'namespace App.Orders;',
          '',
          'public class OrderService',
          '{',
          '    private readonly OrderRepository _repo = new OrderRepository();',
          '',
          '    public void CreateOrder(string id)',
          '    {',
          '        _repo.Save(id);',
          '    }',
          '}',
        ].join('\n'),
        'utf8',
      );

      const results = await service.analyzeProjectFiles(
        tmpDir,
        ['OrderRepository.cs', 'OrderService.cs'],
        async (rel) => fs.readFile(path.join(tmpDir, rel), 'utf8'),
      );

      const serviceResult = results.find(
        (r) => r.filePath === 'OrderService.cs',
      );
      expect(serviceResult?.analyzer).toBe('roslyn');
      expect(serviceResult?.imports).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ source: 'System', line: 1 }),
        ]),
      );
      expect(serviceResult?.symbols).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'OrderService', kind: 'class' }),
          expect.objectContaining({
            name: 'CreateOrder',
            kind: 'method',
            containerName: 'OrderService',
          }),
        ]),
      );
      expect(serviceResult?.references).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            symbolName: 'Save',
            kind: 'call',
            targetFilePath: 'OrderRepository.cs',
            targetSymbol: 'OrderRepository.Save',
          }),
          expect.objectContaining({
            symbolName: 'OrderRepository',
            kind: 'type',
            targetFilePath: 'OrderRepository.cs',
            targetSymbol: 'OrderRepository',
          }),
        ]),
      );
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }, 20000);
});
