import { HttpStatus } from '@nestjs/common';
import { AiReasoningRequest } from '../src/infrastructure/ai/ai-provider.types';
import { AiService } from '../src/infrastructure/ai/ai.service';
import { AppError } from '../src/infrastructure/errors/app.error';
import { ContextEngineService } from '../src/modules/context-engine/context-engine.service';
import { PreparedContextBundle } from '../src/modules/context-engine/context-engine.types';
import { ChangeUnderstandingService } from '../src/modules/decision-engine/change-understanding.service';
import { DecisionEngineService } from '../src/modules/decision-engine/decision-engine.service';
import { ImpactAnalysisService } from '../src/modules/impact-analysis/impact-analysis.service';

function makeBundle(overrides?: Partial<PreparedContextBundle>): PreparedContextBundle {
  return {
    sessionId: 'sess-1',
    prRevisionId: 'rev-1',
    repositoryId: 'repo-1',
    headCommitSha: 'abcdef1234567',
    contextQuality: 'limited',
    limitations: [
      'No linked work item, acceptance criteria, or external business specification was supplied.',
    ],
    items: [
      {
        id: 'diff-1',
        sourceType: 'pr_diff',
        sourceId: 'f1',
        filePath: 'src/service.ts',
        explicitOrInferred: 'explicit',
        retrievalReason: 'PR modified diff hunk',
        commitSha: 'abcdef1234567',
        reliability: 'high',
        priorityScore: 100,
        estimatedTokens: 40,
        content: [
          '@@ -1,2 +1,3 @@',
          ' export function greet(): string {',
          '+  return "hello";',
          ' }',
        ].join('\n'),
      },
      {
        id: 'test-1',
        sourceType: 'related_test',
        sourceId: 't1',
        filePath: 'test/service.spec.ts',
        explicitOrInferred: 'inferred',
        retrievalReason: 'Matching test',
        commitSha: 'abcdef1234567',
        reliability: 'medium',
        priorityScore: 80,
        estimatedTokens: 20,
        content: 'expect(greet()).toBe("hello");',
      },
    ],
    checkpoints: [],
    stats: {
      totalTokens: 60,
      tokenBudget: 24000,
      droppedItemsCount: 0,
      batchCount: 1,
      cacheHits: 0,
      cacheMisses: 1,
    },
    ...overrides,
  };
}

function createMockAi(findings: unknown[] = []): AiService {
  return {
    isAvailable: () => true,
    reasonStructured: jest.fn((req: AiReasoningRequest) => {
      if (req.systemPrompt.includes('technical change understanding')) {
        return Promise.resolve({
          provider: 'openai_compatible',
          model: 'test-model',
          data: {
            technicalSummary:
              'Updates service greeting implementation with explicit return string.',
            inferredIntent: 'Standardize greeting output in service.',
            intentAlignment: 'aligned',
            intentAlignmentRationale: 'Code diff matches stated service change.',
            modifiedContracts: [],
            importantChanges: [
              {
                title: 'Update greet return value',
                filePath: 'src/service.ts',
                summary: 'Returns "hello".',
              },
            ],
            riskHypotheses: [],
            knowledgeGaps: [],
          },
        });
      }
      return Promise.resolve({
        provider: 'openai_compatible',
        model: 'test-model',
        data: { findings },
      });
    }),
  } as unknown as AiService;
}

describe('Phase 7 — Decision Engine Evaluation, Evidence & Blocker Override', () => {
  const disabledAi = {
    isAvailable: () => false,
    reasonStructured: jest.fn(),
  } as unknown as AiService;

  const dummyContext = {} as ContextEngineService;
  const dummyImpact = {} as ImpactAnalysisService;

  it('does not penalize missing business requirements (Missing context != defect)', async () => {
    const passingAi = createMockAi([]);

    const engine = new DecisionEngineService(
      passingAi,
      dummyContext,
      dummyImpact,
    );

    const report = await engine.evaluate({
      contextBundle: makeBundle(),
      deterministicChecks: [
        {
          name: 'tsc-build',
          category: 'build',
          passed: true,
          summary: 'Build passed',
        },
        {
          name: 'unit-tests',
          category: 'test',
          passed: true,
          summary: 'All unit tests passed',
        },
      ],
    });

    const businessDim = report.dimensionAssessments.find(
      (d) => d.dimension === 'business_compliance',
    );
    expect(businessDim?.status).toBe('not_evaluated');
    expect(businessDim?.score).toBeNull();
    expect(report.evaluationCoverage.sufficientForApproval).toBe(true);
    expect(report.score).toBe(100);
    expect(report.blockerOverrideApplied).toBe(false);
    expect(report.recommendation).toBe('approve');
    expect(report.findings).toEqual([
      expect.objectContaining({
        dimension: 'business_compliance',
        classification: 'not_verifiable',
        severity: 'info',
      }),
    ]);
  });

  it('enforces critical finding override even when aggregate score is high', async () => {
    const passingAi = createMockAi([]);

    const engine = new DecisionEngineService(
      passingAi,
      dummyContext,
      dummyImpact,
    );

    const bundle = makeBundle({
      items: [
        {
          id: 'diff-secret',
          sourceType: 'pr_diff',
          sourceId: 'f1',
          filePath: 'src/config.ts',
          explicitOrInferred: 'explicit',
          retrievalReason: 'PR added diff hunk',
          commitSha: 'abcdef1234567',
          reliability: 'high',
          priorityScore: 100,
          estimatedTokens: 30,
          content: [
            '@@ -1,1 +1,2 @@',
            '+const apiKey = "sk-1234567890abcdef123456";',
          ].join('\n'),
        },
        {
          id: 'test-1',
          sourceType: 'related_test',
          sourceId: 't1',
          filePath: 'test/config.spec.ts',
          explicitOrInferred: 'inferred',
          retrievalReason: 'Matching test',
          commitSha: 'abcdef1234567',
          reliability: 'medium',
          priorityScore: 80,
          estimatedTokens: 20,
          content: 'expect(true).toBe(true);',
        },
      ],
    });

    const report = await engine.evaluate({
      contextBundle: bundle,
      deterministicChecks: [
        { name: 'build', category: 'build', passed: true, summary: 'Passed' },
        { name: 'tests', category: 'test', passed: true, summary: 'Passed' },
      ],
    });

    expect(report.score).toBeGreaterThanOrEqual(80);
    expect(report.blockerOverrideApplied).toBe(true);
    expect(report.recommendation).toBe('request_changes');
    expect(report.blockers).toEqual([
      expect.objectContaining({
        classification: 'confirmed_finding',
        severity: 'critical',
        origin: 'deterministic',
      }),
    ]);
  });

  it('detects empty catch, console.log, and TODO markers with file/line citations', async () => {
    const engine = new DecisionEngineService(
      disabledAi,
      dummyContext,
      dummyImpact,
    );

    const bundle = makeBundle({
      items: [
        {
          id: 'diff-patterns',
          sourceType: 'pr_diff',
          sourceId: 'f1',
          filePath: 'src/handler.ts',
          explicitOrInferred: 'explicit',
          retrievalReason: 'PR diff',
          commitSha: 'abcdef1234567',
          reliability: 'high',
          priorityScore: 100,
          estimatedTokens: 50,
          content: [
            '@@ -10,1 +10,4 @@',
            '+try { run(); } catch (e) {}',
            '+console.log("debug");',
            '+// TODO: handle timeout',
          ].join('\n'),
        },
      ],
    });

    const report = await engine.evaluate({ contextBundle: bundle });
    expect(report.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          dimension: 'logic_behavior',
          classification: 'potential_concern',
          evidence: [
            expect.objectContaining({ filePath: 'src/handler.ts', startLine: 10 }),
          ],
        }),
        expect.objectContaining({
          dimension: 'code_quality',
          title: expect.stringContaining('console.log'),
          evidence: [
            expect.objectContaining({ filePath: 'src/handler.ts', startLine: 11 }),
          ],
        }),
        expect.objectContaining({
          dimension: 'code_quality',
          title: expect.stringContaining('TODO/FIXME'),
          evidence: [
            expect.objectContaining({ filePath: 'src/handler.ts', startLine: 12 }),
          ],
        }),
      ]),
    );
  });

  it('validates AI-reasoned findings against files in the prepared context bundle', async () => {
    const mockAi = createMockAi([
      {
        dimension: 'logic_behavior',
        severity: 'medium',
        confidence: 'medium',
        title: 'Missing null guard',
        description: 'Input could be null.',
        whyItMatters: 'May throw TypeError at runtime.',
        filePath: 'src/service.ts',
        startLine: 2,
        explanation: 'Observed in src/service.ts diff',
      },
      {
        dimension: 'logic_behavior',
        severity: 'high',
        confidence: 'low',
        title: 'Hallucinated file issue',
        description: 'Not in bundle.',
        whyItMatters: 'Should be filtered out.',
        filePath: 'src/nonexistent.ts',
        explanation: 'Hallucinated',
      },
    ]);

    const engine = new DecisionEngineService(mockAi, dummyContext, dummyImpact);
    const report = await engine.evaluate({ contextBundle: makeBundle() });

    expect(report.aiUsed).toBe(true);
    expect(
      report.findings.some((f) => f.title === 'Missing null guard'),
    ).toBe(true);
    expect(
      report.findings.some((f) => f.title === 'Hallucinated file issue'),
    ).toBe(false);
    const aiFinding = report.findings.find(
      (f) => f.title === 'Missing null guard',
    );
    expect(aiFinding?.origin).toBe('ai_reasoned');
    expect(aiFinding?.classification).toBe('potential_concern');
  });

  it('marks unverified dimensions partially_evaluated without 100/100 and routes to needs_review', async () => {
    const engine = new DecisionEngineService(
      disabledAi,
      dummyContext,
      dummyImpact,
    );

    const report = await engine.evaluate({
      contextBundle: makeBundle({
        items: [makeBundle().items[0]],
      }),
    });

    const techDim = report.dimensionAssessments.find(
      (d) => d.dimension === 'technical_correctness',
    );
    const logicDim = report.dimensionAssessments.find(
      (d) => d.dimension === 'logic_behavior',
    );
    const qualityDim = report.dimensionAssessments.find(
      (d) => d.dimension === 'code_quality',
    );

    expect(techDim?.status).toBe('partially_evaluated');
    expect(techDim?.score).toBeNull();
    expect(logicDim?.status).toBe('partially_evaluated');
    expect(logicDim?.score).toBeNull();
    expect(qualityDim?.status).toBe('partially_evaluated');
    expect(qualityDim?.score).toBeNull();
    expect(report.evaluationCoverage.sufficientForApproval).toBe(false);
    expect(report.recommendation).toBe('needs_review');
  });

  it('routes critical potential concerns to needs_review rather than automatic confirmed request_changes', async () => {
    const criticalConcernAi = createMockAi([
      {
        dimension: 'logic_behavior',
        severity: 'critical',
        confidence: 'medium',
        title: 'Potential role check mismatch',
        description: 'Role casing may reject valid HR tokens.',
        whyItMatters: 'Authorization check could fail.',
        filePath: 'src/service.ts',
        startLine: 2,
        explanation: 'Changed role string detected in diff.',
      },
    ]);

    const engine = new DecisionEngineService(
      criticalConcernAi,
      dummyContext,
      dummyImpact,
    );

    const report = await engine.evaluate({
      contextBundle: makeBundle(),
      deterministicChecks: [
        { name: 'build', category: 'build', passed: true, summary: 'Passed' },
        { name: 'tests', category: 'test', passed: true, summary: 'Passed' },
      ],
    });

    expect(report.blockerOverrideApplied).toBe(false);
    expect(report.score).toBeGreaterThanOrEqual(80);
    expect(report.recommendation).toBe('needs_review');
  });

  it('degrades gracefully when AI provider throws and preserves deterministic findings', async () => {
    const failingAi = {
      isAvailable: () => true,
      reasonStructured: jest
        .fn()
        .mockRejectedValue(
          new AppError('AI gateway unavailable', 'AI_PROVIDER_ERROR', HttpStatus.BAD_GATEWAY),
        ),
    } as unknown as AiService;

    const engine = new DecisionEngineService(
      failingAi,
      dummyContext,
      dummyImpact,
    );

    const report = await engine.evaluate({
      contextBundle: makeBundle({
        items: [
          {
            id: 'diff-log',
            sourceType: 'pr_diff',
            sourceId: 'f1',
            filePath: 'src/handler.ts',
            explicitOrInferred: 'explicit',
            retrievalReason: 'PR diff',
            commitSha: 'abcdef1234567',
            reliability: 'high',
            priorityScore: 100,
            estimatedTokens: 30,
            content: '@@ -1,1 +1,2 @@\n+console.log("trace");',
          },
        ],
      }),
    });

    expect(report.aiUsed).toBe(false);
    expect(report.partialFailures).toEqual([
      expect.objectContaining({
        stage: 'ai_reasoning',
        code: 'AI_PROVIDER_ERROR',
      }),
    ]);
    expect(report.findings.some((f) => f.title.includes('console.log'))).toBe(
      true,
    );
    expect(report.recommendation).toBe('needs_review');
  });

  it('synthesizes structured AI Change Understanding from sparse PR metadata and filters unknown files', async () => {
    const mockAi = {
      isAvailable: () => true,
      reasonStructured: jest.fn().mockResolvedValue({
        provider: 'openai_compatible',
        model: 'gemini-2.5-flash',
        data: {
          technicalSummary:
            'Replaces static data with dynamic API client and controller authorization updates.',
          inferredIntent: 'Convert static resignation flow into API-backed workflow.',
          intentAlignment: 'aligned',
          intentAlignmentRationale: 'Matches sparse PR title "Resignation Dynamic".',
          modifiedContracts: [
            {
              area: 'authorization',
              name: 'ResignationsController',
              changeSummary: 'Expanded role attribute from Hr to HR,Admin.',
              filePaths: ['src/service.ts', 'src/hallucinated.ts'],
            },
          ],
          importantChanges: [
            {
              title: 'Service update',
              filePath: 'src/service.ts',
              summary: 'Dynamic handler.',
            },
            {
              title: 'Fake file change',
              filePath: 'src/does-not-exist.ts',
              summary: 'Should be filtered out.',
            },
          ],
          riskHypotheses: ['Case-sensitive Hr vs HR role claim mismatch.'],
          knowledgeGaps: ['No unit tests found for controller role checks.'],
        },
      }),
    } as unknown as AiService;

    const svc = new ChangeUnderstandingService(mockAi);
    const res = await svc.analyze(
      makeBundle({
        items: [
          makeBundle().items[0],
          {
            id: 'meta-sparse',
            sourceType: 'pr_metadata',
            sourceId: 'pr-1',
            explicitOrInferred: 'explicit',
            retrievalReason: 'Sparse title',
            commitSha: 'abcdef1234567',
            reliability: 'unverified_intent',
            priorityScore: 60,
            estimatedTokens: 10,
            content: 'PR #1: Resignation Dynamic',
          },
        ],
      }),
    );

    expect(res.aiUsed).toBe(true);
    expect(res.understanding?.source).toBe('ai');
    expect(res.understanding?.technicalSummary).toContain('dynamic API client');
    expect(res.understanding?.modifiedContracts[0]?.filePaths).toEqual([
      'src/service.ts',
    ]);
    expect(res.understanding?.importantChanges).toHaveLength(1);
    expect(res.understanding?.riskHypotheses).toEqual([
      'Case-sensitive Hr vs HR role claim mismatch.',
    ]);
  });
});
