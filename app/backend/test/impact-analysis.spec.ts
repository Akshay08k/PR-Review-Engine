import {
  buildImpactExplanation,
  extractComponentName,
  extractDomainFileTokens,
  isCallerLinkedToChangedFiles,
  isGenericIdentifier,
  isTestFilePath,
  scoreImpactCandidate,
} from '../src/modules/impact-analysis/impact-ranker';

describe('Phase 6 — Impact Ranker & Component Helpers', () => {
  it('identifies test paths and logical component names', () => {
    expect(isTestFilePath('test/order.spec.ts')).toBe(true);
    expect(isTestFilePath('src/orders/OrderTests.cs')).toBe(true);
    expect(isTestFilePath('src/orders/order.service.ts')).toBe(false);

    expect(extractComponentName('src/orders/order.service.ts')).toBe('orders');
    expect(extractComponentName('src/billing/tax.ts')).toBe('billing');
    expect(extractComponentName('test/order.spec.ts')).toBe('test');
    expect(extractComponentName('README.md')).toBe('root');
  });

  it('ranks direct callers higher than transitive dependents and builds evidence explanations', () => {
    const direct = scoreImpactCandidate({
      distance: 1,
      reasons: new Set(['direct_caller', 'direct_dependent']),
      evidenceCount: 2,
    });
    expect(direct.impactLevel).toBe('high');
    expect(direct.impactScore).toBeGreaterThanOrEqual(85);

    const transitive = scoreImpactCandidate({
      distance: 2,
      reasons: new Set(['transitive_dependent']),
      evidenceCount: 1,
    });
    expect(transitive.impactLevel).toBe('medium');
    expect(transitive.impactScore).toBeLessThan(direct.impactScore);

    const far = scoreImpactCandidate({
      distance: 3,
      reasons: new Set(['transitive_dependent']),
      evidenceCount: 1,
    });
    expect(far.impactLevel).toBe('low');

    const explanation = buildImpactExplanation('src/orders/order.ts', 1, [
      {
        sourceFilePath: 'src/orders/order.ts',
        targetFilePath: 'src/pricing/discount.ts',
        line: 4,
        relationship: 'symbol_call',
        symbolOrSource: 'computeDiscount',
        explanation:
          'src/orders/order.ts:4 calls or references computeDiscount',
      },
    ]);
    expect(explanation).toContain('src/orders/order.ts:4');
  });

  it('filters out generic identifier collisions unless domain/import linkage confirms relationship', () => {
    expect(isGenericIdentifier('Status')).toBe(true);
    expect(isGenericIdentifier('GetAllAsync')).toBe(true);
    expect(isGenericIdentifier('ToDto')).toBe(true);
    expect(isGenericIdentifier('computeDiscount')).toBe(false);
    expect(extractDomainFileTokens('Backend/HRMS/ResignationRepository.cs')).toEqual([
      'resignationrepository',
      'resignation',
    ]);

    const sharedParams = {
      symbolName: 'GetAllAsync',
      symbolKind: 'method' as const,
      containerName: 'ResignationRepository',
      changedFileSet: new Set([
        'Backend/HRMS/HRMS.Infrastructure/Repositories/ResignationRepository.cs',
      ]),
      directImportingFiles: new Set<string>(),
      changedDomainTokens: new Set(['resignation']),
      changedContainerSymbols: new Set(['resignationrepository', 'iresignationrepository']),
    };

    const unrelatedCaller = isCallerLinkedToChangedFiles({
      ...sharedParams,
      caller: {
        id: 'ref-1',
        repositoryId: 'r1',
        revisionId: 'rev1',
        sourceFileId: 'f-unrelated',
        sourceFilePath: 'Backend/HRMS/Handlers/GetAllEmailTemplatesQueryHandler.cs',
        symbolName: 'GetAllAsync',
        kind: 'call',
        line: 31,
        targetFilePath: null,
        targetSymbol: null,
      },
      callerFileImports: [
        {
          id: 'i1',
          repositoryId: 'r1',
          revisionId: 'rev1',
          sourceFileId: 'f-unrelated',
          sourceFilePath: 'Backend/HRMS/Handlers/GetAllEmailTemplatesQueryHandler.cs',
          importSource: 'HRMS.Domain.EmailTemplates',
          specifiers: [],
          line: 1,
        },
      ],
      callerFileReferences: [
        {
          id: 'ref-2',
          repositoryId: 'r1',
          revisionId: 'rev1',
          sourceFileId: 'f-unrelated',
          sourceFilePath: 'Backend/HRMS/Handlers/GetAllEmailTemplatesQueryHandler.cs',
          symbolName: 'IEmailTemplateRepository',
          kind: 'type',
          line: 12,
          targetFilePath: null,
          targetSymbol: null,
        },
      ],
    });
    expect(unrelatedCaller).toBe(false);

    const realCaller = isCallerLinkedToChangedFiles({
      ...sharedParams,
      caller: {
        id: 'ref-3',
        repositoryId: 'r1',
        revisionId: 'rev1',
        sourceFileId: 'f-real',
        sourceFilePath: 'Backend/HRMS/Handlers/GetAllResignationsHandler.cs',
        symbolName: 'GetAllAsync',
        kind: 'call',
        line: 23,
        targetFilePath: null,
        targetSymbol: null,
      },
      callerFileImports: [],
      callerFileReferences: [
        {
          id: 'ref-4',
          repositoryId: 'r1',
          revisionId: 'rev1',
          sourceFileId: 'f-real',
          sourceFilePath: 'Backend/HRMS/Handlers/GetAllResignationsHandler.cs',
          symbolName: 'IResignationRepository',
          kind: 'type',
          line: 10,
          targetFilePath: null,
          targetSymbol: null,
        },
      ],
    });
    expect(realCaller).toBe(true);
  });
});
