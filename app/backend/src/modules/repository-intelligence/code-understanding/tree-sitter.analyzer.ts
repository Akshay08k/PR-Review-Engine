import { Injectable } from '@nestjs/common';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
import Parser = require('web-tree-sitter');
import {
  ExtractedImport,
  ExtractedReference,
  ExtractedSymbol,
  FileAnalysisInput,
  FileAnalysisResult,
  LanguageAnalyzer,
  SupportedLanguage,
  SymbolKind,
} from './code-understanding.types';

const WASM_GRAMMAR_MAP: Partial<Record<SupportedLanguage, string>> = {
  typescript: 'tree-sitter-typescript.wasm',
  tsx: 'tree-sitter-tsx.wasm',
  javascript: 'tree-sitter-javascript.wasm',
  csharp: 'tree-sitter-c_sharp.wasm',
  python: 'tree-sitter-python.wasm',
  go: 'tree-sitter-go.wasm',
  rust: 'tree-sitter-rust.wasm',
  java: 'tree-sitter-java.wasm',
};

const SYMBOL_NODE_KIND: Record<string, SymbolKind> = {
  class_declaration: 'class',
  class_definition: 'class',
  interface_declaration: 'interface',
  function_declaration: 'function',
  function_definition: 'function',
  function_item: 'function',
  method_declaration: 'method',
  method_definition: 'method',
  type_alias_declaration: 'type',
  type_declaration: 'type',
  enum_declaration: 'enum',
  struct_item: 'type',
  trait_item: 'interface',
  namespace_declaration: 'namespace',
};

@Injectable()
export class TreeSitterAnalyzer implements LanguageAnalyzer {
  readonly name = 'tree-sitter' as const;
  private initPromise: Promise<void> | null = null;
  private readonly languages = new Map<SupportedLanguage, Parser.Language>();
  private readonly wasmDir: string;

  constructor() {
    const wasmsPkg = require.resolve('tree-sitter-wasms/package.json');
    this.wasmDir = path.join(path.dirname(wasmsPkg), 'out');
  }

  supports(language: SupportedLanguage): boolean {
    return language in WASM_GRAMMAR_MAP;
  }

  async analyzeFile(input: FileAnalysisInput): Promise<FileAnalysisResult> {
    if (!this.supports(input.language)) {
      return {
        filePath: input.filePath,
        language: input.language,
        analyzer: 'none',
        symbols: [],
        imports: [],
        references: [],
      };
    }

    await this.ensureInitialized();
    const lang = await this.getLanguage(input.language);
    const parser = new Parser();
    parser.setLanguage(lang);

    const tree = parser.parse(input.content);
    if (!tree) {
      parser.delete();
      return {
        filePath: input.filePath,
        language: input.language,
        analyzer: 'tree-sitter',
        symbols: [],
        imports: [],
        references: [],
      };
    }

    try {
      const symbols: ExtractedSymbol[] = [];
      const imports: ExtractedImport[] = [];
      const references: ExtractedReference[] = [];

      this.walkNode(
        tree.rootNode,
        input.filePath,
        undefined,
        symbols,
        imports,
        references,
      );

      return {
        filePath: input.filePath,
        language: input.language,
        analyzer: 'tree-sitter',
        symbols,
        imports,
        references: this.dedupeReferences(references),
      };
    } finally {
      tree.delete();
      parser.delete();
    }
  }

  private async ensureInitialized(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = Parser.init();
    }
    await this.initPromise;
  }

  private async getLanguage(
    language: SupportedLanguage,
  ): Promise<Parser.Language> {
    const cached = this.languages.get(language);
    if (cached) {
      return cached;
    }
    const wasmFile = WASM_GRAMMAR_MAP[language];
    if (!wasmFile) {
      throw new Error(`Unsupported Tree-sitter language: ${language}`);
    }
    const wasmBytes = await fs.readFile(path.join(this.wasmDir, wasmFile));
    const loaded = await Parser.Language.load(wasmBytes);
    this.languages.set(language, loaded);
    return loaded;
  }

  private walkNode(
    node: Parser.SyntaxNode,
    filePath: string,
    containerName: string | undefined,
    symbols: ExtractedSymbol[],
    imports: ExtractedImport[],
    references: ExtractedReference[],
  ): void {
    let nextContainer = containerName;

    const symbolKind = SYMBOL_NODE_KIND[node.type];
    if (symbolKind) {
      const name = this.extractSymbolName(node);
      if (name) {
        symbols.push({
          name,
          kind: symbolKind,
          filePath,
          startLine: node.startPosition.row + 1,
          endLine: node.endPosition.row + 1,
          ...(containerName ? { containerName } : {}),
        });
        if (
          symbolKind === 'class' ||
          symbolKind === 'interface' ||
          symbolKind === 'namespace'
        ) {
          nextContainer = name;
        }
      }
    }

    if (
      node.type === 'import_statement' ||
      node.type === 'import_from_statement' ||
      node.type === 'import_declaration' ||
      node.type === 'using_directive' ||
      node.type === 'use_declaration'
    ) {
      const imp = this.extractImport(node, filePath);
      if (imp) {
        imports.push(imp);
      }
    }

    if (
      node.type === 'call_expression' ||
      node.type === 'invocation_expression' ||
      node.type === 'call'
    ) {
      const target = node.childForFieldName('function') ?? node.namedChild(0);
      const name = this.extractReferenceName(target);
      if (name) {
        references.push({
          symbolName: name,
          kind: 'call',
          filePath,
          line: node.startPosition.row + 1,
        });
      }
    } else if (
      node.type === 'new_expression' ||
      node.type === 'object_creation_expression'
    ) {
      const target =
        node.childForFieldName('constructor') ??
        node.childForFieldName('type') ??
        node.namedChild(0);
      const name = this.extractReferenceName(target);
      if (name) {
        references.push({
          symbolName: name,
          kind: 'type',
          filePath,
          line: node.startPosition.row + 1,
        });
      }
    } else if (node.type === 'type_identifier') {
      references.push({
        symbolName: node.text,
        kind: 'type',
        filePath,
        line: node.startPosition.row + 1,
      });
    }

    for (const child of node.namedChildren) {
      this.walkNode(
        child,
        filePath,
        nextContainer,
        symbols,
        imports,
        references,
      );
    }
  }

  private extractSymbolName(node: Parser.SyntaxNode): string | null {
    const nameNode =
      node.childForFieldName('name') ??
      node.childForFieldName('declarator') ??
      node.namedChildren.find(
        (c) =>
          c.type === 'identifier' ||
          c.type === 'type_identifier' ||
          c.type === 'property_identifier',
      );
    return nameNode ? nameNode.text.trim() : null;
  }

  private extractImport(
    node: Parser.SyntaxNode,
    filePath: string,
  ): ExtractedImport | null {
    const line = node.startPosition.row + 1;
    const specifiers: string[] = [];

    const sourceNode =
      node.childForFieldName('source') ??
      node.childForFieldName('module_name') ??
      this.findFirstByType(node, ['string', 'string_fragment', 'dotted_name', 'qualified_name', 'identifier']);

    const rawSource = sourceNode?.text ?? '';
    const source = rawSource.replace(/^['"`]|['"`]$/g, '').trim();
    if (!source) {
      return null;
    }

    for (const desc of node.descendantsOfType([
      'import_specifier',
      'identifier',
      'dotted_name',
    ])) {
      if (sourceNode && desc.id === sourceNode.id) {
        continue;
      }
      const text = desc.text.trim();
      if (text && text !== source && !specifiers.includes(text)) {
        specifiers.push(text);
      }
    }

    return { source, specifiers, filePath, line };
  }

  private findFirstByType(
    node: Parser.SyntaxNode,
    types: string[],
  ): Parser.SyntaxNode | null {
    for (const t of types) {
      const matches = node.descendantsOfType(t);
      if (matches.length > 0) {
        return matches[0];
      }
    }
    return null;
  }

  private extractReferenceName(node: Parser.SyntaxNode | null): string | null {
    if (!node) {
      return null;
    }
    if (
      node.type === 'identifier' ||
      node.type === 'type_identifier' ||
      node.type === 'property_identifier'
    ) {
      return node.text.trim();
    }
    if (
      node.type === 'member_expression' ||
      node.type === 'member_access_expression' ||
      node.type === 'attribute'
    ) {
      return node.text.trim();
    }
    return null;
  }

  private dedupeReferences(
    refs: ExtractedReference[],
  ): ExtractedReference[] {
    const seen = new Set<string>();
    const out: ExtractedReference[] = [];
    for (const ref of refs) {
      const key = `${ref.kind}:${ref.line}:${ref.symbolName}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(ref);
      }
    }
    return out;
  }
}
