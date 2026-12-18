import {
  buildImpactExplanation,
  extractComponentName,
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
});
