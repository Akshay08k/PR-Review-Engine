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

  it('A4: runs multi-focus behavioral reasoning passes with impact and feedback notes, deduplicates overlapping findings, and preserves suggestedFix and verificationQuestion', async () => {
    const { BehavioralReasoningService } = await import(
      '../src/modules/decision-engine/behavioral-reasoning.service'
    );

    const seenPrompts: string[] = [];
    const ai = {
      isAvailable: () => true,
      reasonStructured: jest.fn(async (req: AiReasoningRequest) => {
        seenPrompts.push(req.userPrompt);
        if (req.systemPrompt.includes('technical change understanding')) {
          return {
            provider: 'openai_compatible',
            model: 'mock-a4',
            data: {
              technicalSummary: 'Updates role claim and resignation query sorting.',
              inferredIntent: 'Allow HR and Admin roles and fetch latest resignation.',
              intentAlignment: 'aligned',
              intentAlignmentRationale: 'Matches PR change.',
              modifiedContracts: [],
              importantChanges: [
                {
                  title: 'Update ResignationController role claim',
                  filePath: 'src/service.ts',
                  summary: 'Changes role attribute from Hr to HR,Admin.',
                },
              ],
              riskHypotheses: ['Role claim mismatch between HR and Hr.'],
              knowledgeGaps: [],
            },
          };
        }
        if (req.systemPrompt.includes('security, and data-integrity')) {
          return {
            provider: 'openai_compatible',
            model: 'mock-a4',
            data: {
              findings: [
                {
                  focusArea: 'security_authorization',
                  dimension: 'technical_correctness',
                  severity: 'high',
                  confidence: 'medium',
                  title: 'Role claim casing changed from Hr to HR,Admin',
                  description:
                    'Role checks are case-sensitive in ASP.NET Core; tokens with Hr may now get 403.',
                  whyItMatters: 'Authorized HR users could be locked out at runtime.',
                  suggestedFix:
                    'Verify JWT role claim normalization or support canonical role policies.',
                  verificationQuestion:
                    'Do issued JWT tokens emit Role = "HR" or "Hr"?',
                  filePath: 'src/service.ts',
                  startLine: 10,
                  explanation: 'Diff changes [Authorize(Roles = "Hr")] to "HR,Admin".',
                },
                {
                  focusArea: 'data_integrity',
                  dimension: 'logic_behavior',
                  severity: 'medium',
                  confidence: 'medium',
                  title: 'Ordering only on CreatedAt may be non-deterministic',
                  description: 'Tie-breaking uses no secondary key.',
                  whyItMatters: 'Two rows with equal timestamps may return an older record.',
                  suggestedFix:
                    'Chain .ThenByDescending(r => r.Id) before .FirstOrDefaultAsync().',
                  verificationQuestion:
                    'Can two resignation records share the same CreatedAt timestamp?',
                  filePath: 'src/service.ts',
                  startLine: 20,
                  explanation: 'OrderByDescending(r => r.CreatedAt).FirstOrDefaultAsync()',
                },
              ],
            },
          };
        }
        return {
          provider: 'openai_compatible',
          model: 'mock-a4',
          data: {
            findings: [
              {
                focusArea: 'caller_contract_compatibility',
                dimension: 'logic_behavior',
                severity: 'high',
                confidence: 'high',
                title: 'Same-day resignation records lack deterministic Id tie-breaker',
                description:
                  'Downstream callers expecting latest status may receive wrong row on equal timestamps.',
                whyItMatters: 'Callers display stale resignation status when ties occur.',
                suggestedFix:
                  'Order by CreatedAt descending, then Id descending in GetByEmployeeIdAsync.',
                verificationQuestion:
                  'Does ResignationService assume the newest Id wins?',
                filePath: 'src/service.ts',
                startLine: 22,
                explanation: 'Caller ResignationService reads FirstOrDefaultAsync result.',
              },
            ],
          },
        };
      }),
    } as unknown as AiService;

    const bundle = makeBundle({
      items: [
        {
          ...makeBundle().items[0],
          content: [
            '@@ -10,1 +10,1 @@',
            '+[Authorize(Roles = "HR,Admin")]',
            '+OrderByDescending(r => r.CreatedAt).FirstOrDefaultAsync()',
          ].join('\n'),
        },
        {
          id: 'caller-1',
          sourceType: 'caller',
          sourceId: 'c1',
          filePath: 'src/resignation.service.ts',
          explicitOrInferred: 'inferred',
          retrievalReason: 'Direct caller of GetByEmployeeIdAsync',
          commitSha: 'abcdef1234567',
          reliability: 'high',
          priorityScore: 90,
          estimatedTokens: 30,
          content: 'const latest = await repo.GetByEmployeeIdAsync(id);',
        },
      ],
    });

    const impactReport = {
      repositoryId: 'repo-1',
      headCommitSha: 'abcdef1234567',
      maxDepth: 2,
      changedFiles: ['src/service.ts'],
      changedSymbols: ['GetByEmployeeIdAsync'],
      impactedItems: [
        {
          filePath: 'src/resignation.service.ts',
          component: 'src',
          impactScore: 80,
          impactLevel: 'high' as const,
          distance: 1,
          isTestFile: false,
          reasons: ['direct_caller' as const],
          evidence: [],
          explanation: 'Calls GetByEmployeeIdAsync',
        },
      ],
      impactedTests: [],
      affectedComponents: ['src'],
      summary: {
        changedFilesCount: 1,
        impactedFilesCount: 1,
        impactedTestsCount: 0,
        affectedComponentsCount: 1,
        highImpactCount: 1,
        mediumImpactCount: 0,
        lowImpactCount: 0,
      },
    };

    const feedbackLearning = {
      listActiveCalibrations: jest.fn(async () => []),
      listRecentFeedbackNotes: jest.fn(async () => [
        '[rejected security:role] Verify JWT claim casing first',
      ]),
    };

    const service = new DecisionEngineService(
      ai,
      {} as ContextEngineService,
      {} as ImpactAnalysisService,
      feedbackLearning as unknown as ConstructorParameters<
        typeof DecisionEngineService
      >[3],
      new ChangeUnderstandingService(ai),
      new BehavioralReasoningService(ai),
    );

    const res = await service.evaluate({
      contextBundle: bundle,
      impactReport,
    });

    expect(res.aiUsed).toBe(true);
    expect(seenPrompts.some((p) => p.includes('src/resignation.service.ts'))).toBe(true);
    expect(
      seenPrompts.some((p) =>
        p.includes('[rejected security:role] Verify JWT claim casing first'),
      ),
    ).toBe(true);

    const aiFindings = res.findings.filter((f) => f.origin === 'ai_reasoned');
    // Line 20 (data_integrity) and line 22 (caller_contract_compatibility) are within <=3 lines on src/service.ts and share dimension logic_behavior -> merged
    expect(aiFindings).toHaveLength(2);
    const mergedOrderFinding = aiFindings.find(
      (f) => f.evidence[0]?.startLine === 20 || f.evidence[0]?.startLine === 22,
    );
    expect(mergedOrderFinding).toBeDefined();
    expect(mergedOrderFinding?.severity).toBe('high');
    expect(mergedOrderFinding?.evidence.length).toBeGreaterThanOrEqual(2);
    expect(mergedOrderFinding?.suggestedFix).toBeTruthy();
    expect(mergedOrderFinding?.verificationQuestion).toBeTruthy();
    expect(
      aiFindings.some((f) => f.focusArea === 'security_authorization'),
    ).toBe(true);
  });

  it('A4: preserves Pass A findings when Pass B throws a provider error', async () => {
    const { BehavioralReasoningService } = await import(
      '../src/modules/decision-engine/behavioral-reasoning.service'
    );
    const ai = {
      isAvailable: () => true,
      reasonStructured: jest.fn(async (req: AiReasoningRequest) => {
        if (req.systemPrompt.includes('security, and data-integrity')) {
          return {
            provider: 'openai_compatible',
            model: 'mock-a4',
            data: {
              findings: [
                {
                  focusArea: 'security_authorization',
                  dimension: 'technical_correctness',
                  severity: 'high',
                  confidence: 'medium',
                  title: 'Missing ownership check in endpoint',
                  description:
                    'Any authenticated user may query another employee record.',
                  whyItMatters: 'Unauthorized PII disclosure across employees.',
                  suggestedFix:
                    'Enforce User.FindFirst("employeeId") == employeeId.',
                  verificationQuestion:
                    'Is employeeId validated inside the handler?',
                  filePath: 'src/service.ts',
                  startLine: 5,
                  explanation:
                    'Route accepts employeeId without comparing token claim.',
                },
              ],
            },
          };
        }
        throw new Error('rate limit exceeded');
      }),
    } as unknown as AiService;

    const behavioral = new BehavioralReasoningService(ai);
    const bundle = makeBundle({
      items: [
        makeBundle().items[0],
        {
          id: 'caller-1',
          sourceType: 'caller',
          sourceId: 'c1',
          filePath: 'src/caller.ts',
          explicitOrInferred: 'inferred',
          retrievalReason: 'Caller',
          commitSha: 'abcdef1234567',
          reliability: 'high',
          priorityScore: 85,
          estimatedTokens: 20,
          content: 'greet();',
        },
      ],
    });

    const out = await behavioral.analyze({
      bundle,
      feedbackNotes: [],
    });

    expect(out.aiUsed).toBe(true);
    expect(out.aiFindings).toHaveLength(1);
    expect(out.aiFindings[0].focusArea).toBe('security_authorization');
    expect(out.aiFindings[0].suggestedFix).toContain('employeeId');
    expect(out.aiFindings[0].verificationQuestion).toContain('employeeId');
    expect(out.aiFailures).toHaveLength(1);
    expect(out.aiFailures[0].message).toContain('rate limit exceeded');
  });

  it('A5: rejects fabricated lines, mismatched snippets, and nonexistent symbols while calibrating downgraded vs verified findings and promoting strict critical blockers', async () => {
    const { FindingEvidenceVerifier } = await import(
      '../src/modules/decision-engine/finding-evidence-verifier.service'
    );
    const { BehavioralReasoningService } = await import(
      '../src/modules/decision-engine/behavioral-reasoning.service'
    );

    const filesByCommit: Record<string, Record<string, string>> = {
      abcdef1234567: {
        'src/auth.ts': [
          'export class AuthController {',
          '  authorize(role: string) {',
          '    const apiKey = "sk-live-secret-token-1234567890";',
          '    if (role === "Admin" || role === "HR") return true;',
          '    return false;',
          '  }',
          '  // padding 7',
          '  // padding 8',
          '  // padding 9',
          '  // padding 10',
          '  // padding 11',
          '  // padding 12',
          '  // padding 13',
          '  helper() { return 42; }',
          '}',
        ].join('\n'),
        'src/deleted-only-at-base.ts': undefined as unknown as string,
      },
      base0000001: {
        'src/deleted-only-at-base.ts': [
          'export function legacyCheck() {',
          '  return true;',
          '}',
        ].join('\n'),
      },
    };

    const mockRepoService = {
      getRepositoryOrThrow: jest.fn(async () => ({
        id: 'repo-1',
        rootPath: '/repos/test',
      })),
    };
    const mockKnowledge = {
      findSymbolsInFile: jest.fn(
        async (_repoId: string, _sha: string, filePath: string) =>
          filePath === 'src/auth.ts'
            ? [
                {
                  id: 's1',
                  repositoryId: 'repo-1',
                  revisionId: 'r1',
                  fileId: 'f1',
                  filePath: 'src/auth.ts',
                  name: 'authorize',
                  kind: 'method' as const,
                  containerName: 'AuthController',
                  startLine: 2,
                  endLine: 6,
                  analyzer: 'tree-sitter',
                },
                {
                  id: 's2',
                  repositoryId: 'repo-1',
                  revisionId: 'r1',
                  fileId: 'f1',
                  filePath: 'src/auth.ts',
                  name: 'helper',
                  kind: 'method' as const,
                  containerName: 'AuthController',
                  startLine: 7,
                  endLine: 7,
                  analyzer: 'tree-sitter',
                },
              ]
            : [],
      ),
    };
    const mockGit = {
      readFileAtRevision: jest.fn(
        async (_root: string, sha: string, filePath: string) => {
          const text = filesByCommit[sha]?.[filePath];
          if (typeof text !== 'string') {
            throw new Error(`Not found ${sha}:${filePath}`);
          }
          return Buffer.from(text, 'utf8');
        },
      ),
    };

    const verifier = new FindingEvidenceVerifier(
      mockRepoService as unknown as ConstructorParameters<
        typeof FindingEvidenceVerifier
      >[0],
      mockKnowledge as unknown as ConstructorParameters<
        typeof FindingEvidenceVerifier
      >[1],
      mockGit as unknown as ConstructorParameters<
        typeof FindingEvidenceVerifier
      >[2],
    );

    const ai = {
      isAvailable: () => true,
      reasonStructured: jest.fn(async (req: AiReasoningRequest) => {
        if (req.systemPrompt.includes('technical change understanding')) {
          return {
            provider: 'openai_compatible',
            model: 'mock-a5',
            data: {
              technicalSummary: 'Auth controller update.',
              inferredIntent: 'Update role check.',
              intentAlignment: 'aligned',
              intentAlignmentRationale: 'Matches.',
              modifiedContracts: [],
              importantChanges: [],
              riskHypotheses: [],
              knowledgeGaps: [],
            },
          };
        }
        return {
          provider: 'openai_compatible',
          model: 'mock-a5',
          data: {
            findings: [
              // 1. Adversarial: fabricated out-of-bounds line number -> MUST BE REJECTED
              {
                focusArea: 'logic_edge_cases',
                dimension: 'logic_behavior',
                severity: 'high',
                confidence: 'high',
                title: 'Fabricated line number bug',
                description: 'Line 999 has bad check.',
                whyItMatters: 'Fake claim.',
                filePath: 'src/auth.ts',
                startLine: 999,
                explanation: 'Fake line.',
              },
              // 2. Adversarial: mismatched snippet absent from file -> MUST BE REJECTED
              {
                focusArea: 'security_authorization',
                dimension: 'technical_correctness',
                severity: 'critical',
                confidence: 'high',
                title: 'Fabricated SQL injection snippet',
                description: 'Executes raw SQL.',
                whyItMatters: 'Fake SQLi claim.',
                filePath: 'src/auth.ts',
                startLine: 4,
                snippet: 'db.executeRaw("DROP TABLE users")',
                explanation: 'Hallucinated snippet.',
              },
              // 3. Adversarial: nonexistent symbol -> MUST BE REJECTED
              {
                focusArea: 'logic_edge_cases',
                dimension: 'logic_behavior',
                severity: 'high',
                confidence: 'high',
                title: 'Nonexistent symbol crash',
                description: 'FakeMethod crashes.',
                whyItMatters: 'Fake symbol claim.',
                filePath: 'src/auth.ts',
                startLine: 2,
                symbolName: 'NonExistentGhostMethod',
                explanation: 'Hallucinated symbol.',
              },
              // 4. Downgraded: snippet exists elsewhere (line 7 instead of line 2) -> DOWNGRADED, NOT VERIFIED
              {
                focusArea: 'logic_edge_cases',
                dimension: 'code_quality',
                severity: 'medium',
                confidence: 'high',
                title: 'Misplaced helper snippet line',
                description: 'Helper returns magic number.',
                whyItMatters: 'Readability.',
                filePath: 'src/auth.ts',
                startLine: 2,
                snippet: 'helper() { return 42; }',
                explanation: 'Quoted wrong line.',
              },
              // 5. Verified indisputable CRITICAL finding (real line, exact snippet, verified symbol, high conf) -> PROMOTED TO confirmed_finding BLOCKER
              {
                focusArea: 'security_authorization',
                dimension: 'technical_correctness',
                severity: 'critical',
                confidence: 'high',
                title: 'Verified role bypass & credential exposure',
                description: 'Verified issue in AuthController.authorize.',
                whyItMatters: 'Real security flaw.',
                filePath: 'src/auth.ts',
                startLine: 4,
                snippet: 'if (role === "Admin" || role === "HR") return true;',
                symbolName: 'authorize',
                explanation: 'Observed exact authorization condition.',
              },
              // 6. Verified deleted file fallback at baseCommitSha + redacted secret extraction
              {
                focusArea: 'logic_edge_cases',
                dimension: 'logic_behavior',
                severity: 'low',
                confidence: 'medium',
                title: 'Deleted legacy check removal impact',
                description: 'legacyCheck removed in head.',
                whyItMatters: 'Callers may depend on it.',
                filePath: 'src/deleted-only-at-base.ts',
                startLine: 2,
                symbolName: 'legacyCheck',
                explanation: 'Present at base commit.',
              },
            ],
          },
        };
      }),
    } as unknown as AiService;

    const bundle = makeBundle({
      items: [
        {
          ...makeBundle().items[0],
          filePath: 'src/auth.ts',
          content: '@@ -1,5 +1,5 @@\n+export class AuthController {}',
        },
        {
          id: 'del-1',
          sourceType: 'pr_diff',
          sourceId: 'f2',
          filePath: 'src/deleted-only-at-base.ts',
          explicitOrInferred: 'explicit',
          retrievalReason: 'Deleted in PR',
          commitSha: 'abcdef1234567',
          reliability: 'high',
          priorityScore: 90,
          estimatedTokens: 20,
          content: '@@ -1,3 +0,0 @@\n-export function legacyCheck() {}',
        },
      ],
    });

    const engine = new DecisionEngineService(
      ai,
      {} as ContextEngineService,
      {} as ImpactAnalysisService,
      undefined,
      new ChangeUnderstandingService(ai),
      new BehavioralReasoningService(ai),
      verifier,
    );

    const report = await engine.evaluate({
      contextBundle: bundle,
      baseCommitSha: 'base0000001',
      deterministicChecks: [
        { name: 'build', category: 'build', passed: true, summary: 'Passed' },
        { name: 'test', category: 'test', passed: true, summary: 'Passed' },
      ],
    });

    const titles = report.findings.map((f) => f.title);
    expect(titles).not.toContain('Fabricated line number bug');
    expect(titles).not.toContain('Fabricated SQL injection snippet');
    expect(titles).not.toContain('Nonexistent symbol crash');

    const downgraded = report.findings.find(
      (f) => f.title === 'Misplaced helper snippet line',
    );
    expect(downgraded?.evidenceVerification?.status).toBe('downgraded');
    expect(downgraded?.confidence).toBe('medium');
    expect(downgraded?.classification).toBe('potential_concern');

    const verifiedCritical = report.findings.find(
      (f) => f.title === 'Verified role bypass & credential exposure',
    );
    expect(verifiedCritical?.evidenceVerification?.status).toBe('verified');
    expect(verifiedCritical?.evidenceVerification?.symbolVerified).toBe(true);
    expect(verifiedCritical?.classification).toBe('confirmed_finding');
    expect(report.blockerOverrideApplied).toBe(true);
    expect(report.recommendation).toBe('request_changes');

    const baseFileFinding = report.findings.find(
      (f) => f.title === 'Deleted legacy check removal impact',
    );
    expect(baseFileFinding?.evidenceVerification?.status).toBe('verified');

    expect(report.evidenceCalibration).toEqual(
      expect.objectContaining({
        totalAiCandidates: 6,
        verifiedCount: 2,
        downgradedCount: 1,
        rejectedCount: 3,
        promotedCriticalCount: 1,
      }),
    );
  });

  it('S1: keeps summary AI separate from behavioral reasoning when behavioral pass fails, preserves deterministic findings, and never inflates logic_behavior or test_confidence', async () => {
    const { BehavioralReasoningService } = await import(
      '../src/modules/decision-engine/behavioral-reasoning.service'
    );

    const summaryOnlyAi = {
      isAvailable: () => true,
      reasonStructured: jest.fn(async (req: AiReasoningRequest) => {
        if (req.systemPrompt.includes('technical change understanding')) {
          return {
            provider: 'openai_compatible',
            model: 'mock-s1',
            data: {
              technicalSummary: 'Updates service handler without tests.',
              inferredIntent: 'Refactor greeting.',
              intentAlignment: 'aligned',
              intentAlignmentRationale: 'Matches diff.',
              modifiedContracts: [],
              importantChanges: [],
              riskHypotheses: [],
              knowledgeGaps: [],
            },
          };
        }
        throw new Error('upstream rate limit');
      }),
    } as unknown as AiService;

    const engine = new DecisionEngineService(
      summaryOnlyAi,
      {} as ContextEngineService,
      {} as ImpactAnalysisService,
      undefined,
      new ChangeUnderstandingService(summaryOnlyAi),
      new BehavioralReasoningService(summaryOnlyAi),
    );

    const report = await engine.evaluate({
      contextBundle: makeBundle({
        items: [
          {
            id: 'diff-s1',
            sourceType: 'pr_diff',
            sourceId: 'f1',
            filePath: 'src/service.ts',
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

    // S1.1: Summary AI succeeded, behavioral reasoning failed -> strictly separated
    expect(report.aiUsed).toBe(true);
    expect(report.evaluationCoverage.aiChangeSummary).toBe(true);
    expect(report.evaluationCoverage.aiBehavioralReasoning).toBe(false);
    expect(report.evaluationCoverage.aiReasoning).toBe(false);
    expect(report.evaluationCoverage.executionVerification).toBe(false);
    expect(report.evaluationCoverage.evidenceCategories).toEqual({
      static: true,
      execution: false,
      reasoning: false,
    });

    // S1.2: Unevaluated/unexecuted dimensions do not receive 100/100 or 80/100
    const logicDim = report.dimensionAssessments.find(
      (d) => d.dimension === 'logic_behavior',
    );
    const testDim = report.dimensionAssessments.find(
      (d) => d.dimension === 'test_confidence',
    );
    const techDim = report.dimensionAssessments.find(
      (d) => d.dimension === 'technical_correctness',
    );
    expect(logicDim?.status).toBe('partially_evaluated');
    expect(logicDim?.score).toBeNull();
    expect(testDim?.status).toBe('not_evaluated');
    expect(testDim?.score).toBeNull();
    expect(techDim?.score).toBeNull();

    // Deterministic findings survive partial AI failure and overall score is not published (< 45% weight, no execution)
    expect(report.findings.some((f) => f.title.includes('console.log'))).toBe(true);
    expect(report.partialFailures.length).toBeGreaterThanOrEqual(1);
    expect(report.score).toBeNull();
    expect(report.scoreSummary?.scoreStatus).toBe('not_scored');
    expect(report.scoreSummary?.evaluatedWeightRatio).toBe(0.1);
    expect(report.recommendation).toBe('needs_review');
  });

  it('S1: prevents AI + build evidence alone from approving without test execution', async () => {
    const passingAi = createMockAi([]);
    const engine = new DecisionEngineService(
      passingAi,
      {} as ContextEngineService,
      {} as ImpactAnalysisService,
    );

    const report = await engine.evaluate({
      contextBundle: makeBundle(),
      deterministicChecks: [
        { name: 'tsc-build', category: 'build', passed: true, summary: 'Build passed' },
      ],
    });

    expect(report.evaluationCoverage.build).toBe(true);
    expect(report.evaluationCoverage.test).toBe(false);
    expect(report.evaluationCoverage.aiBehavioralReasoning).toBe(true);
    expect(report.evaluationCoverage.sufficientForApproval).toBe(false);
    expect(report.recommendation).toBe('needs_review');
    expect(report.score).toBeNull();
    expect(report.scoreSummary?.scoreStatus).toBe('not_scored');
    expect(report.scoreSummary?.evaluatedWeightRatio).toBe(0.35);

    const logicDim = report.dimensionAssessments.find(
      (d) => d.dimension === 'logic_behavior',
    );
    expect(logicDim?.status).toBe('partially_evaluated');
    expect(logicDim?.score).toBeNull();
  });

  it('S1-Hardening: enforces critical blocker precedence across scores 99, 86, 40 and routes unresolved high/critical concerns and incomplete evidence to needs_review', async () => {
    const { scoreDecisionEvaluation } = await import(
      '../src/modules/decision-engine/scoring-model'
    );
    const fullChecks = [
      { name: 'build', category: 'build' as const, passed: true, summary: 'Passed' },
      { name: 'lint', category: 'lint' as const, passed: true, summary: 'Passed' },
      { name: 'test', category: 'test' as const, passed: true, summary: 'Passed' },
    ];
    const cleanBundle = makeBundle();

    // Case 1: Aggregate score 99 + Confirmed critical -> request_changes
    const score99 = scoreDecisionEvaluation({
      findings: [
        {
          id: 'det-secret:a.ts:1',
          dimension: 'technical_correctness',
          classification: 'confirmed_finding',
          severity: 'critical',
          confidence: 'high',
          title: 'Confirmed critical leak',
          description: 'Hardcoded secret',
          whyItMatters: 'Credential leak',
          evidence: [],
          origin: 'deterministic',
        },
      ],
      contextBundle: cleanBundle,
      deterministicChecks: fullChecks,
      aiChangeSummaryUsed: true,
      aiBehavioralReasoningUsed: true,
      config: {
        weights: {
          technical_correctness: 0.02,
          logic_behavior: 0.38,
          code_quality: 0.25,
          test_confidence: 0.25,
          change_risk: 0.1,
        },
      },
    });
    expect(score99.score).toBe(99);
    expect(score99.blockerOverrideApplied).toBe(true);
    expect(score99.recommendation).toBe('request_changes');

    // Case 2: Aggregate score 86 + Confirmed critical -> request_changes
    const score86 = scoreDecisionEvaluation({
      findings: [
        {
          id: 'det-secret:a.ts:2',
          dimension: 'technical_correctness',
          classification: 'confirmed_finding',
          severity: 'critical',
          confidence: 'high',
          title: 'Confirmed critical secret',
          description: 'Hardcoded secret',
          whyItMatters: 'Credential leak',
          evidence: [],
          origin: 'deterministic',
        },
      ],
      contextBundle: cleanBundle,
      deterministicChecks: fullChecks,
      aiChangeSummaryUsed: true,
      aiBehavioralReasoningUsed: true,
    });
    expect(score86.score).toBe(86);
    expect(score86.blockerOverrideApplied).toBe(true);
    expect(score86.recommendation).toBe('request_changes');

    // Case 3: Low score (~40) + Confirmed critical -> request_changes
    const score40 = scoreDecisionEvaluation({
      findings: [
        {
          id: 'det-secret:a.ts:3',
          dimension: 'technical_correctness',
          classification: 'confirmed_finding',
          severity: 'critical',
          confidence: 'high',
          title: 'Critical security flaw',
          description: 'Hardcoded secret',
          whyItMatters: 'Security',
          evidence: [],
          origin: 'deterministic',
        },
        {
          id: 'det-check:test:unit',
          dimension: 'test_confidence',
          classification: 'confirmed_finding',
          severity: 'critical',
          confidence: 'high',
          title: 'Test suite failed',
          description: 'Multiple tests failed',
          whyItMatters: 'Regression',
          evidence: [],
          origin: 'deterministic',
        },
        {
          id: 'ai:logic:1',
          dimension: 'logic_behavior',
          classification: 'confirmed_finding',
          severity: 'critical',
          confidence: 'high',
          title: 'Critical logic crash',
          description: 'Null dereference',
          whyItMatters: 'Crash',
          evidence: [],
          origin: 'ai_reasoned',
        },
        {
          id: 'ai:quality:1',
          dimension: 'code_quality',
          classification: 'confirmed_finding',
          severity: 'critical',
          confidence: 'high',
          title: 'Critical quality failure',
          description: 'Severe fault',
          whyItMatters: 'Broken',
          evidence: [],
          origin: 'ai_reasoned',
        },
      ],
      contextBundle: cleanBundle,
      deterministicChecks: [
        { name: 'build', category: 'build', passed: true, summary: 'Passed' },
        { name: 'lint', category: 'lint', passed: true, summary: 'Passed' },
        { name: 'test', category: 'test', passed: false, summary: 'Failed' },
      ],
      aiChangeSummaryUsed: true,
      aiBehavioralReasoningUsed: true,
    });
    expect(score40.score).toBeLessThanOrEqual(56);
    expect(score40.blockerOverrideApplied).toBe(true);
    expect(score40.recommendation).toBe('request_changes');

    // Case 4: High score (95+) + Unresolved critical-risk concern -> needs_review
    const criticalConcern95 = scoreDecisionEvaluation({
      findings: [
        {
          id: 'ai:auth:1',
          dimension: 'logic_behavior',
          classification: 'potential_concern',
          severity: 'critical',
          confidence: 'medium',
          title: 'Potential auth bypass',
          description: 'Role casing may differ',
          whyItMatters: 'Access risk',
          evidence: [],
          origin: 'ai_reasoned',
        },
      ],
      contextBundle: cleanBundle,
      deterministicChecks: fullChecks,
      aiChangeSummaryUsed: true,
      aiBehavioralReasoningUsed: true,
      config: {
        weights: {
          technical_correctness: 0.35,
          logic_behavior: 0.1,
          code_quality: 0.2,
          test_confidence: 0.25,
          change_risk: 0.1,
        },
      },
    });
    expect(criticalConcern95.score).toBeGreaterThanOrEqual(95);
    expect(criticalConcern95.blockerOverrideApplied).toBe(false);
    expect(criticalConcern95.recommendation).toBe('needs_review');

    // Unresolved high-risk concern must also route to needs_review, never approve_with_comments
    const highConcern95 = scoreDecisionEvaluation({
      findings: [
        {
          id: 'ai:rbac:1',
          dimension: 'change_risk',
          classification: 'potential_concern',
          severity: 'high',
          confidence: 'high',
          title: 'Unresolved RBAC scope risk',
          description: 'Manager scoping unverified',
          whyItMatters: 'Privilege risk',
          evidence: [],
          origin: 'ai_reasoned',
        },
      ],
      contextBundle: cleanBundle,
      deterministicChecks: fullChecks,
      aiChangeSummaryUsed: true,
      aiBehavioralReasoningUsed: true,
    });
    expect(highConcern95.score).toBeGreaterThanOrEqual(95);
    expect(highConcern95.recommendation).toBe('needs_review');

    // Case 5: No blocker, mandatory evidence incomplete (no tests) -> needs_review + capped secondary score
    const incompleteNoTests = scoreDecisionEvaluation({
      findings: [],
      contextBundle: cleanBundle,
      deterministicChecks: [
        { name: 'build', category: 'build', passed: true, summary: 'Passed' },
      ],
      aiChangeSummaryUsed: true,
      aiBehavioralReasoningUsed: true,
    });
    expect(incompleteNoTests.evaluationCoverage.sufficientForApproval).toBe(false);
    expect(incompleteNoTests.score).toBeNull();
    expect(incompleteNoTests.scoreSummary.scoreStatus).toBe('not_scored');
    expect(incompleteNoTests.recommendation).toBe('needs_review');
    expect(incompleteNoTests.scoreSummary.unscoredReason).toContain('Not scored');

    // Case 6: Score >= 95, No blocker, mandatory evidence satisfied -> eligible for approval
    const cleanApproved = scoreDecisionEvaluation({
      findings: [],
      contextBundle: cleanBundle,
      deterministicChecks: fullChecks,
      aiChangeSummaryUsed: true,
      aiBehavioralReasoningUsed: true,
    });
    expect(cleanApproved.score).toBe(100);
    expect(cleanApproved.evaluationCoverage.sufficientForApproval).toBe(true);
    expect(cleanApproved.scoreSummary.isCompositeMeaningful).toBe(true);
    expect(cleanApproved.recommendation).toBe('approve');
  });

  it('S1-Hardening: distinguishes all test-suite existence and execution states including infra unavailable, trusted CI, and unknown repo absence', async () => {
    const { scoreDecisionEvaluation } = await import(
      '../src/modules/decision-engine/scoring-model'
    );
    const bundleWithoutTests = makeBundle({
      items: [makeBundle().items[0]],
    });

    // 1. Unknown / not positively identified in context (does not claim repo has no tests)
    const unknownState = scoreDecisionEvaluation({
      findings: [],
      contextBundle: bundleWithoutTests,
    });
    expect(unknownState.evaluationCoverage.testSuiteState).toBe(
      'no_test_suite_positively_identified',
    );
    expect(unknownState.evaluationCoverage.testExecutionState).toBe('not_attempted');
    const unknownTestDim = unknownState.dimensionAssessments.find(
      (d) => d.dimension === 'test_confidence',
    );
    expect(unknownTestDim?.status).toBe('not_evaluated');
    expect(unknownTestDim?.score).toBeNull();
    expect(unknownTestDim?.rationale).toContain(
      'does not prove absence in repository',
    );

    // 2. Confirmed absent through repository inspection
    const confirmedAbsent = scoreDecisionEvaluation({
      findings: [],
      contextBundle: bundleWithoutTests,
      repositoryTestSuiteConfirmedAbsent: true,
    });
    expect(confirmedAbsent.evaluationCoverage.testSuiteState).toBe(
      'no_test_suite_confirmed',
    );
    expect(
      confirmedAbsent.dimensionAssessments.find(
        (d) => d.dimension === 'test_confidence',
      )?.rationale,
    ).toContain('confirmed no automated test suite exists');

    // 3. Tests identified in context but not executed
    const identifiedNotRun = scoreDecisionEvaluation({
      findings: [],
      contextBundle: makeBundle(), // includes test/service.spec.ts
    });
    expect(identifiedNotRun.evaluationCoverage.testSuiteState).toBe(
      'tests_identified',
    );
    expect(identifiedNotRun.evaluationCoverage.testExecutionState).toBe(
      'not_executed',
    );
    expect(
      identifiedNotRun.dimensionAssessments.find(
        (d) => d.dimension === 'test_confidence',
      )?.status,
    ).toBe('partially_evaluated');
    expect(
      identifiedNotRun.dimensionAssessments.find(
        (d) => d.dimension === 'test_confidence',
      )?.score,
    ).toBeNull();

    // 4. Infrastructure unavailable even when test check entry supplied
    const infraUnavailable = scoreDecisionEvaluation({
      findings: [],
      contextBundle: makeBundle(),
      deterministicChecks: [
        {
          name: 'jest',
          category: 'test',
          passed: false,
          executionStatus: 'infrastructure_unavailable',
          summary: 'Docker test runner unavailable',
        },
      ],
    });
    expect(infraUnavailable.evaluationCoverage.test).toBe(false);
    expect(infraUnavailable.evaluationCoverage.testExecutionState).toBe(
      'infrastructure_unavailable',
    );
    expect(infraUnavailable.evaluationCoverage.sufficientForApproval).toBe(false);
    expect(infraUnavailable.recommendation).toBe('needs_review');

    // 5. Trustworthy external CI evidence passed -> eligible for approval
    const trustedCiPassed = scoreDecisionEvaluation({
      findings: [],
      contextBundle: bundleWithoutTests,
      deterministicChecks: [
        {
          name: 'github-actions-ci',
          category: 'test',
          passed: true,
          source: 'trusted_ci',
          summary: 'CI suite 42/42 passed',
        },
      ],
      aiChangeSummaryUsed: true,
      aiBehavioralReasoningUsed: true,
    });
    expect(trustedCiPassed.evaluationCoverage.trustedCiEvidence).toBe(true);
    expect(trustedCiPassed.evaluationCoverage.testExecutionState).toBe(
      'trusted_ci_passed',
    );
    expect(trustedCiPassed.evaluationCoverage.sufficientForApproval).toBe(true);
    expect(trustedCiPassed.recommendation).toBe('approve');
  });

  it('S2: isolates AI feedback calibration by scoped ruleKey and deduplicates overlapping deterministic/AI findings without dropping distinct ones', async () => {
    const { BehavioralReasoningService } = await import(
      '../src/modules/decision-engine/behavioral-reasoning.service'
    );
    const ai = {
      isAvailable: () => true,
      reasonStructured: jest.fn(async (req: AiReasoningRequest) => {
        if (req.systemPrompt.includes('principal software engineer reviewing PR changes')) {
          return {
            provider: 'openai_compatible',
            model: 'mock-s2',
            data: {
              technicalSummary: 'Updates service logic.',
              inferredIntent: 'Process employee requests.',
              intentAlignment: 'aligned',
              intentAlignmentRationale: 'Matches diff.',
              modifiedContracts: [],
              importantChanges: [],
              riskHypotheses: ['Check authorization and error paths.'],
              knowledgeGaps: [],
            },
          };
        }
        if (req.systemPrompt.includes('security, and data-integrity')) {
          return {
            provider: 'openai_compatible',
            model: 'mock-s2',
            data: {
              findings: [
                {
                  focusArea: 'security_authorization',
                  dimension: 'technical_correctness',
                  severity: 'high',
                  confidence: 'high',
                  title: 'Missing ownership check in endpoint',
                  description: 'Caller ID is not checked against token claim.',
                  whyItMatters: 'Unauthorized data access.',
                  filePath: 'src/service.ts',
                  startLine: 1,
                  explanation: 'Line 1 exports service without claim check.',
                },
                {
                  focusArea: 'logic_edge_cases',
                  dimension: 'logic_behavior',
                  severity: 'medium',
                  confidence: 'medium',
                  title: 'Missing null guard on lookup result',
                  description: 'Lookup result can be undefined.',
                  whyItMatters: 'Throws unhandled TypeError.',
                  filePath: 'src/service.ts',
                  startLine: 18,
                  explanation: 'Dereferences lookup result directly.',
                },
              ],
            },
          };
        }
        return {
          provider: 'openai_compatible',
          model: 'mock-s2',
          data: {
            findings: [
              {
                focusArea: 'test_confidence',
                dimension: 'test_confidence',
                severity: 'medium',
                confidence: 'high',
                title: 'Missing unit tests for service handler',
                description: 'src/service.ts lacks automated unit tests.',
                whyItMatters: 'Unverified behavior.',
                suggestedFix: 'Add Jest tests covering ownership check and null lookup.',
                verificationQuestion: 'Were manual tests executed?',
                filePath: 'src/service.ts',
                startLine: 1,
                explanation: 'No test file covers service.ts.',
              },
              {
                focusArea: 'caller_contract_compatibility',
                dimension: 'logic_behavior',
                severity: 'medium',
                confidence: 'medium',
                title: 'Response DTO field rename breaks legacy consumer',
                description: 'Payload shape changed.',
                whyItMatters: 'Client deserialization mismatch.',
                filePath: 'src/service.ts',
                startLine: 30,
                explanation: 'Changed output property name.',
              },
            ],
          },
        };
      }),
    } as unknown as AiService;

    const feedbackLearning = {
      listActiveCalibrations: jest.fn(async () => [
        // Legacy overly broad key must NOT suppress everything, and suppressing DTO contract rule
        // must only suppress that scoped category, leaving security + null_safety active!
        {
          id: 'cal-legacy',
          repositoryId: 'repo-1',
          ruleKey: 'ai',
          action: 'suppress',
          reason: 'Legacy overly broad key',
          sourceMetrics: {},
          enabled: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          id: 'cal-contract',
          repositoryId: 'repo-1',
          ruleKey:
            'ai:caller_contract_tests:caller_contract_compatibility:contract_compatibility',
          action: 'suppress',
          reason: 'Intentional v2 DTO migration',
          sourceMetrics: {},
          enabled: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ]),
      listRecentFeedbackNotes: jest.fn(async () => []),
    };

    const bundle: PreparedContextBundle = {
      sessionId: 'sess-s2',
      prRevisionId: 'rev-s2',
      repositoryId: 'repo-1',
      headCommitSha: 'deadbeefs2',
      contextQuality: 'limited',
      limitations: [],
      items: [
        {
          id: 'diff-1',
          sourceType: 'pr_diff',
          sourceId: 'src/service.ts',
          filePath: 'src/service.ts',
          explicitOrInferred: 'explicit',
          retrievalReason: 'Changed',
          commitSha: 'deadbeefs2',
          reliability: 'high',
          priorityScore: 100,
          estimatedTokens: 60,
          content: [
            '@@ -1,2 +1,3 @@',
            '+export function runService(id: string) { return id; }',
          ].join('\n'),
        },
        {
          id: 'caller-1',
          sourceType: 'caller',
          sourceId: 'src/caller.ts',
          filePath: 'src/caller.ts',
          explicitOrInferred: 'explicit',
          retrievalReason: 'Direct caller of runService',
          commitSha: 'deadbeefs2',
          reliability: 'high',
          priorityScore: 80,
          estimatedTokens: 30,
          content: 'export function callIt() { return runService("1"); }',
        },
      ],
      checkpoints: [
        {
          batchIndex: 0,
          filePaths: [
            'src/resignation.repo.ts',
            'src/resignation.controller.ts',
            'src/resignation.service.ts',
          ],
          completedAt: '2026-12-27T00:00:00Z',
          itemIds: ['diff-1', 'diff-2', 'caller-1'],
          estimatedTokens: 110,
        },
        {
          batchIndex: 1,
          filePaths: [
            'src/extra-1.ts',
            'src/extra-2.ts',
            'src/extra-3.ts',
            'src/extra-4.ts',
          ],
          completedAt: '2026-12-27T00:00:00Z',
          itemIds: ['extra-1', 'extra-2', 'extra-3', 'extra-4'],
          estimatedTokens: 80,
        },
      ],
      stats: {
        totalTokens: 90,
        tokenBudget: 8000,
        droppedItemsCount: 0,
        batchCount: 1,
        cacheHits: 0,
        cacheMisses: 1,
      },
    };

    const service = new DecisionEngineService(
      ai,
      {} as ContextEngineService,
      {} as ImpactAnalysisService,
      feedbackLearning as unknown as ConstructorParameters<
        typeof DecisionEngineService
      >[3],
      new ChangeUnderstandingService(ai),
      new BehavioralReasoningService(ai),
    );

    const res = await service.evaluate({ contextBundle: bundle });

    // 1. Overlapping missing-test finding (det-tests-missing + AI missing_tests) merged into det-tests-missing while keeping AI fix guidance
    const missingTestFindings = res.findings.filter(
      (f) =>
        f.id.startsWith('det-tests-missing:') ||
        f.title.includes('Missing unit tests'),
    );
    expect(missingTestFindings).toHaveLength(1);
    expect(missingTestFindings[0].id).toBe('det-tests-missing:deadbeefs2');
    expect(missingTestFindings[0].suggestedFix).toContain('Add Jest tests');

    // 2. Scoped suppression removed ONLY the DTO contract finding; security_authorization & null_safety in the same file remain!
    expect(
      res.findings.some((f) => f.title.includes('Response DTO field rename')),
    ).toBe(false);
    expect(
      res.findings.some((f) => f.title.includes('Missing ownership check')),
    ).toBe(true);
    expect(
      res.findings.some((f) => f.title.includes('Missing null guard')),
    ).toBe(true);
    expect(
      res.limitations.some((l) =>
        l.includes(
          'ai:caller_contract_tests:caller_contract_compatibility:contract_compatibility',
        ),
      ),
    ).toBe(true);
  });

  it('S2-Corrective: preserves distinct AI findings within 3 lines sharing dimension, merges true duplicates, aligns missing-test variants, and is stable across repeated runs', async () => {
    const { BehavioralReasoningService } = await import(
      '../src/modules/decision-engine/behavioral-reasoning.service'
    );
    const ai = {
      isAvailable: () => true,
      reasonStructured: jest.fn(async (req: AiReasoningRequest) => {
        if (
          req.systemPrompt.includes('senior software engineer analyzing a Pull Request')
        ) {
          return {
            provider: 'openai_compatible',
            model: 'mock-s2-fix',
            data: {
              technicalSummary: 'Updates service query and error handling.',
              inferredIntent: 'Refactor service.',
              intentAlignment: 'aligned',
              intentAlignmentRationale: 'Aligned.',
              modifiedContracts: [],
              importantChanges: [],
              riskHypotheses: [],
              knowledgeGaps: [],
            },
          };
        }
        if (req.systemPrompt.includes('security, and data-integrity')) {
          return {
            provider: 'openai_compatible',
            model: 'mock-s2-fix',
            data: {
              findings: [
                // Lines 20 and 22: SAME file, <= 3 lines, SAME dimension ('logic_behavior'), DIFFERENT focusArea & root cause -> MUST stay separate
                {
                  focusArea: 'logic_edge_cases',
                  dimension: 'logic_behavior',
                  severity: 'high',
                  confidence: 'high',
                  title: 'Missing null guard on employee lookup',
                  description: 'Employee lookup returns null when absent.',
                  whyItMatters: 'Crashes with NullReferenceException.',
                  filePath: 'src/service.ts',
                  startLine: 20,
                  explanation: 'Dereferences result.Id without null guard.',
                },
                {
                  focusArea: 'data_integrity',
                  dimension: 'logic_behavior',
                  severity: 'medium',
                  confidence: 'medium',
                  title: 'Unbounded query skips pagination limit',
                  description: 'Queries entire history table into memory without Take().',
                  whyItMatters: 'OOM risk under large datasets.',
                  filePath: 'src/service.ts',
                  startLine: 22,
                  explanation: 'ToListAsync() called without Take() page cap.',
                },
                // Line 40: SAME focusArea & dimension, unrelated root cause to line 42 -> MUST stay separate
                {
                  focusArea: 'logic_edge_cases',
                  dimension: 'logic_behavior',
                  severity: 'medium',
                  confidence: 'medium',
                  title: 'Division by zero when quota denominator is zero',
                  description: 'Divides remaining balance by quotaDays.',
                  whyItMatters: 'Produces NaN or Infinity.',
                  filePath: 'src/service.ts',
                  startLine: 40,
                  explanation: 'Arithmetic division lacks zero denominator check.',
                },
                {
                  focusArea: 'logic_edge_cases',
                  dimension: 'logic_behavior',
                  severity: 'medium',
                  confidence: 'medium',
                  title: 'Silent empty catch hides IO timeout',
                  description: 'Swallows network timeout exception.',
                  whyItMatters: 'Masks storage failure.',
                  filePath: 'src/service.ts',
                  startLine: 42,
                  explanation: 'Catch block logs nothing.',
                },
                // Genuine duplicate (pair A at line 60)
                {
                  focusArea: 'logic_edge_cases',
                  dimension: 'logic_behavior',
                  severity: 'medium',
                  confidence: 'medium',
                  title: 'Stale cache entry never invalidates after approval update',
                  description: 'Cache keeps old approval status.',
                  whyItMatters: 'Stale approval state shown.',
                  filePath: 'src/service.ts',
                  startLine: 60,
                  explanation: 'UpdateStatusAsync skips cache eviction.',
                },
              ],
            },
          };
        }
        return {
          provider: 'openai_compatible',
          model: 'mock-s2-fix',
          data: {
            findings: [
              // Genuine duplicate (pair B at line 61) -> MUST consolidate with line 60 and keep suggestedFix
              {
                focusArea: 'logic_edge_cases',
                dimension: 'logic_behavior',
                severity: 'high',
                confidence: 'high',
                title: 'Approval cache entry becomes stale after update',
                description: 'UpdateStatusAsync leaves cached approval value.',
                whyItMatters: 'Consumers read stale approval status.',
                suggestedFix: 'Evict approval cache key inside UpdateStatusAsync.',
                verificationQuestion: 'Does cache TTL mask stale reads?',
                filePath: 'src/service.ts',
                startLine: 61,
                explanation: 'Missing cache eviction on UpdateStatusAsync.',
              },
              // Variant missing-test phrasing ("No automated unit tests") -> MUST merge with det-tests-missing
              {
                focusArea: 'test_confidence',
                dimension: 'test_confidence',
                severity: 'medium',
                confidence: 'high',
                title: 'No automated unit tests for approval update handler',
                description: 'Lacks test coverage for src/service.ts branches.',
                whyItMatters: 'Regressions go undetected.',
                suggestedFix: 'Add unit tests covering null guard, pagination, and cache eviction.',
                filePath: 'src/service.ts',
                startLine: 1,
                explanation: 'No automated tests cover src/service.ts.',
              },
            ],
          },
        };
      }),
    } as unknown as AiService;

    const bundle: PreparedContextBundle = {
      sessionId: 'sess-s2-fix',
      prRevisionId: 'rev-s2-fix',
      repositoryId: 'repo-1',
      headCommitSha: 'deadbeefs2fix',
      contextQuality: 'limited',
      limitations: [],
      items: [
        {
          id: 'diff-1',
          sourceType: 'pr_diff',
          sourceId: 'src/service.ts',
          filePath: 'src/service.ts',
          explicitOrInferred: 'explicit',
          retrievalReason: 'Changed',
          commitSha: 'deadbeefs2fix',
          reliability: 'high',
          priorityScore: 100,
          estimatedTokens: 60,
          content: '@@ -1,2 +1,3 @@\n+export function runService(id: string) { return id; }',
        },
        {
          id: 'caller-1',
          sourceType: 'caller',
          sourceId: 'src/caller.ts',
          filePath: 'src/caller.ts',
          explicitOrInferred: 'explicit',
          retrievalReason: 'Caller',
          commitSha: 'deadbeefs2fix',
          reliability: 'high',
          priorityScore: 80,
          estimatedTokens: 30,
          content: 'export function callIt() { return runService("1"); }',
        },
      ],
      checkpoints: [
        {
          batchIndex: 0,
          filePaths: [
            'src/resignation.repo.ts',
            'src/resignation.controller.ts',
            'src/resignation.service.ts',
          ],
          completedAt: '2026-12-27T00:00:00Z',
          itemIds: ['diff-1', 'diff-2', 'caller-1'],
          estimatedTokens: 110,
        },
        {
          batchIndex: 1,
          filePaths: [
            'src/extra-1.ts',
            'src/extra-2.ts',
            'src/extra-3.ts',
            'src/extra-4.ts',
          ],
          completedAt: '2026-12-27T00:00:00Z',
          itemIds: ['extra-1', 'extra-2', 'extra-3', 'extra-4'],
          estimatedTokens: 80,
        },
      ],
      stats: {
        totalTokens: 90,
        tokenBudget: 8000,
        droppedItemsCount: 0,
        batchCount: 1,
        cacheHits: 0,
        cacheMisses: 1,
      },
    };

    const service = new DecisionEngineService(
      ai,
      {} as ContextEngineService,
      {} as ImpactAnalysisService,
      undefined,
      new ChangeUnderstandingService(ai),
      new BehavioralReasoningService(ai),
    );

    const run1 = await service.evaluate({ contextBundle: bundle });
    const run2 = await service.evaluate({ contextBundle: bundle });

    // Distinct same-file findings within <=3 lines stay separate
    expect(
      run1.findings.some((f) => f.title.includes('Missing null guard')),
    ).toBe(true);
    expect(
      run1.findings.some((f) => f.title.includes('Unbounded query skips pagination')),
    ).toBe(true);
    expect(
      run1.findings.some((f) => f.title.includes('Division by zero')),
    ).toBe(true);
    expect(
      run1.findings.some((f) => f.title.includes('Silent empty catch')),
    ).toBe(true);

    // Genuine cache-eviction duplicates (lines 60 & 61) consolidated into 1 finding keeping suggestedFix
    const staleCacheFindings = run1.findings.filter((f) =>
      f.title.toLowerCase().includes('cache'),
    );
    expect(staleCacheFindings).toHaveLength(1);
    expect(staleCacheFindings[0].severity).toBe('high');
    expect(staleCacheFindings[0].suggestedFix).toContain('Evict approval cache key');

    // "No automated unit tests" consolidated with det-tests-missing preserving AI fix
    const missingTests = run1.findings.filter(
      (f) =>
        f.id.startsWith('det-tests-missing:') ||
        f.title.includes('No automated unit tests'),
    );
    expect(missingTests).toHaveLength(1);
    expect(missingTests[0].id).toBe('det-tests-missing:deadbeefs2fix');
    expect(missingTests[0].suggestedFix).toContain('Add unit tests');

    // Stability across repeated runs
    expect(run2.findings.map((f) => f.id)).toEqual(
      run1.findings.map((f) => f.id),
    );
    expect(run2.findings.map((f) => f.title)).toEqual(
      run1.findings.map((f) => f.title),
    );
  });

  it('S3: tracks all 4 risk-hypothesis resolution states with symbol/evidence/finding traceability, rollover continuity, and repeated-run consistency', async () => {
    const { BehavioralReasoningService } = await import(
      '../src/modules/decision-engine/behavioral-reasoning.service'
    );
    const seenPassPrompts: string[] = [];

    const ai = {
      isAvailable: () => true,
      reasonStructured: jest.fn(async (req: AiReasoningRequest) => {
        seenPassPrompts.push(req.userPrompt);
        if (
          req.systemPrompt.includes('senior software engineer analyzing a Pull Request')
        ) {
          return {
            provider: 'openai_compatible',
            model: 'mock-s3',
            data: {
              technicalSummary: 'Updates ResignationController and repository queries.',
              inferredIntent: 'Enable dynamic resignation workflow.',
              intentAlignment: 'aligned',
              intentAlignmentRationale: 'Matches diff.',
              modifiedContracts: [
                {
                  area: 'api',
                  name: 'ResignationController',
                  changeSummary: 'Opens GetTeamResignations to Manager role',
                  filePaths: ['src/resignation.controller.ts'],
                },
              ],
              importantChanges: [],
              riskHypotheses: [
                'GetByEmployeeIdAsync ordering tie-breaker returns stale record on same-day requests',
                'Employee lookup validates ownership properly for employee callers',
                'Concurrent withdrawal update lacks optimistic concurrency check',
                'Omitted migration rollback impact',
                'Bogus rejection citing nonexistent file',
              ],
              knowledgeGaps: [],
            },
          };
        }

        // Behavioral Pass A & Pass B across windows
        if (req.systemPrompt.includes('security, and data-integrity')) {
          if (req.userPrompt.includes('Window 1/2')) {
            return {
              provider: 'openai_compatible',
              model: 'mock-s3',
              data: {
                findings: [
                  {
                    focusArea: 'data_integrity',
                    dimension: 'logic_behavior',
                    severity: 'medium',
                    confidence: 'high',
                    hypothesisIds: ['RH-1'],
                    title: 'OrderByDescending without ThenByDescending on CreatedAt',
                    description: 'Same-day resignation rows lack deterministic tie-breaker.',
                    whyItMatters: 'Old status may be returned.',
                    suggestedFix: 'Add .ThenByDescending(r => r.Id).',
                    verificationQuestion: 'Can two records share CreatedAt?',
                    filePath: 'src/resignation.repo.ts',
                    startLine: 2,
                    symbolName: 'GetByEmployeeIdAsync',
                    explanation: 'Uses OrderByDescending(CreatedAt) only.',
                  },
                ],
                hypothesisResolutions: [
                  {
                    hypothesisId: 'RH-1',
                    state: 'confirmed',
                    confidence: 'high',
                    filePath: 'src/resignation.repo.ts',
                    startLine: 2,
                    symbolName: 'GetByEmployeeIdAsync',
                    explanation: 'Source uses single OrderByDescending without secondary key.',
                  },
                  {
                    hypothesisId: 'RH-2',
                    state: 'rejected_with_evidence',
                    confidence: 'high',
                    filePath: 'src/resignation.controller.ts',
                    startLine: 3,
                    symbolName: 'GetMyResignations',
                    explanation: 'Verified claim comparison User.FindFirst("employeeId") enforces ownership.',
                  },
                  {
                    hypothesisId: 'RH-5',
                    state: 'rejected_with_evidence',
                    confidence: 'high',
                    filePath: 'src/nonexistent.ts',
                    explanation: 'Invalid file claim must be downgraded to uncertain.',
                  },
                ],
              },
            };
          }
          // Window 2/2 retains Window 1 findings & resolves RH-3 as uncertain (RH-4 intentionally omitted -> not_evaluated)
          return {
            provider: 'openai_compatible',
            model: 'mock-s3',
            data: {
              findings: [],
              hypothesisResolutions: [
                {
                  hypothesisId: 'RH-3',
                  state: 'uncertain',
                  confidence: 'low',
                  filePath: 'src/extra-4.ts',
                  explanation: 'Optimistic concurrency token configuration is external.',
                  verificationQuestion: 'Is EF Core RowVersion configured on entity?',
                },
              ],
            },
          };
        }

        // Pass B returns empty extra findings
        return {
          provider: 'openai_compatible',
          model: 'mock-s3',
          data: { findings: [], hypothesisResolutions: [] },
        };
      }),
    } as unknown as AiService;

    // 7 items triggers 2 rollover windows (partitionBundleByBatches(..., 6))
    const items = [
      {
        id: 'diff-1',
        sourceType: 'pr_diff' as const,
        sourceId: 'src/resignation.repo.ts',
        filePath: 'src/resignation.repo.ts',
        batchIndex: 0,
        explicitOrInferred: 'explicit' as const,
        retrievalReason: 'Changed',
        commitSha: 's3sha1',
        reliability: 'high' as const,
        priorityScore: 100,
        estimatedTokens: 40,
        content: '@@ -1,3 +1,3 @@\n+GetByEmployeeIdAsync()',
      },
      {
        id: 'diff-2',
        sourceType: 'changed_file' as const,
        sourceId: 'src/resignation.controller.ts',
        filePath: 'src/resignation.controller.ts',
        batchIndex: 0,
        explicitOrInferred: 'explicit' as const,
        retrievalReason: 'Changed',
        commitSha: 's3sha1',
        reliability: 'high' as const,
        priorityScore: 95,
        estimatedTokens: 40,
        content: 'export class ResignationController {}',
      },
      {
        id: 'caller-1',
        sourceType: 'caller' as const,
        sourceId: 'src/resignation.service.ts',
        filePath: 'src/resignation.service.ts',
        batchIndex: 0,
        explicitOrInferred: 'explicit' as const,
        retrievalReason: 'Caller',
        commitSha: 's3sha1',
        reliability: 'high' as const,
        priorityScore: 90,
        estimatedTokens: 30,
        content: 'const x = repo.GetByEmployeeIdAsync(id);',
      },
      ...Array.from({ length: 4 }, (_, i) => ({
        id: `extra-${i + 1}`,
        sourceType: 'changed_file' as const,
        sourceId: `src/extra-${i + 1}.ts`,
        filePath: `src/extra-${i + 1}.ts`,
        batchIndex: 1,
        explicitOrInferred: 'explicit' as const,
        retrievalReason: 'Extra context',
        commitSha: 's3sha1',
        reliability: 'medium' as const,
        priorityScore: 50,
        estimatedTokens: 20,
        content: `export const extra${i + 1} = ${i + 1};`,
      })),
    ];

    const bundle: PreparedContextBundle = {
      sessionId: 'sess-s3',
      prRevisionId: 'rev-s3',
      repositoryId: 'repo-s3',
      headCommitSha: 's3sha1',
      contextQuality: 'limited',
      limitations: [],
      items,
      checkpoints: [
        {
          batchIndex: 0,
          filePaths: [
            'src/resignation.repo.ts',
            'src/resignation.controller.ts',
            'src/resignation.service.ts',
          ],
          completedAt: '2026-12-27T00:00:00Z',
          itemIds: ['diff-1', 'diff-2', 'caller-1'],
          estimatedTokens: 110,
        },
        {
          batchIndex: 1,
          filePaths: [
            'src/extra-1.ts',
            'src/extra-2.ts',
            'src/extra-3.ts',
            'src/extra-4.ts',
          ],
          completedAt: '2026-12-27T00:00:00Z',
          itemIds: ['extra-1', 'extra-2', 'extra-3', 'extra-4'],
          estimatedTokens: 80,
        },
      ],
      stats: {
        totalTokens: 220,
        tokenBudget: 24000,
        droppedItemsCount: 0,
        batchCount: 2,
        cacheHits: 0,
        cacheMisses: 7,
      },
    };

    const impactReport = {
      repositoryId: 'repo-s3',
      headCommitSha: 's3sha1',
      maxDepth: 2,
      changedFiles: ['src/resignation.repo.ts', 'src/resignation.controller.ts'],
      changedSymbols: ['GetByEmployeeIdAsync', 'GetMyResignations'],
      impactedItems: [
        {
          filePath: 'src/resignation.service.ts',
          component: 'service',
          impactScore: 88,
          impactLevel: 'high' as const,
          distance: 1,
          isTestFile: false,
          reasons: ['direct_caller' as const],
          evidence: [
            {
              sourceFilePath: 'src/resignation.service.ts',
              targetFilePath: 'src/resignation.repo.ts',
              line: 10,
              relationship: 'symbol_call' as const,
              symbolOrSource: 'GetByEmployeeIdAsync',
              explanation: 'Calls GetByEmployeeIdAsync',
            },
          ],
          explanation: 'Calls GetByEmployeeIdAsync',
        },
      ],
      impactedTests: [],
      affectedComponents: ['repo', 'service'],
      summary: {
        changedFilesCount: 2,
        impactedFilesCount: 1,
        impactedTestsCount: 0,
        affectedComponentsCount: 2,
        highImpactCount: 1,
        mediumImpactCount: 0,
        lowImpactCount: 0,
      },
    };

    const service = new DecisionEngineService(
      ai,
      {} as ContextEngineService,
      {} as ImpactAnalysisService,
      undefined,
      new ChangeUnderstandingService(ai),
      new BehavioralReasoningService(ai),
    );

    const run1 = await service.evaluate({ contextBundle: bundle, impactReport });
    const run2 = await service.evaluate({ contextBundle: bundle, impactReport });

    // Window 2 received continuity recap of Window 1 findings & resolved hypotheses
    expect(
      seenPassPrompts.some((p) =>
        p.includes('Previously resolved hypotheses: RH-1:confirmed'),
      ),
    ).toBe(true);

    // Every risk hypothesis has an explicit resolution state
    const resolutions = run1.riskHypothesisResolutions ?? [];
    expect(resolutions).toHaveLength(5);
    expect(run1.changeSummary.riskHypothesisResolutions).toHaveLength(5);

    const rh1 = resolutions.find((r) => r.hypothesisId === 'RH-1')!;
    const rh2 = resolutions.find((r) => r.hypothesisId === 'RH-2')!;
    const rh3 = resolutions.find((r) => r.hypothesisId === 'RH-3')!;
    const rh4 = resolutions.find((r) => r.hypothesisId === 'RH-4')!;
    const rh5 = resolutions.find((r) => r.hypothesisId === 'RH-5')!;

    // Confirmed + traceability links + confidence vs severity independence
    expect(rh1.state).toBe('confirmed');
    expect(rh1.confidence).toBe('high'); // confidence on hypothesis is high while finding severity is medium
    expect(rh1.changedSymbols).toContain('GetByEmployeeIdAsync');
    expect(rh1.impactedSymbols).toContain('GetByEmployeeIdAsync');
    expect(rh1.resultingFindingIds).toHaveLength(1);
    expect(rh1.evidenceReferences[0]?.filePath).toBe('src/resignation.repo.ts');
    expect(rh1.verificationQuestions).toContain('Can two records share CreatedAt?');
    expect(
      run1.findings.find((f) => f.id === rh1.resultingFindingIds[0])?.severity,
    ).toBe('medium');

    // Rejected with evidence
    expect(rh2.state).toBe('rejected_with_evidence');
    expect(rh2.confidence).toBe('high');
    expect(rh2.evidenceReferences[0]?.filePath).toBe(
      'src/resignation.controller.ts',
    );
    expect(rh2.changedSymbols).toContain('GetMyResignations');

    // Uncertain + verification question preserved
    expect(rh3.state).toBe('uncertain');
    expect(rh3.verificationQuestions).toContain(
      'Is EF Core RowVersion configured on entity?',
    );

    // Omitted hypothesis surfaces explicitly as not_evaluated + limitation disclosed
    expect(rh4.state).toBe('not_evaluated');
    expect(rh4.confidence).toBe('low');
    expect(
      run1.limitations.some((l) => l.includes('RH-4')),
    ).toBe(true);

    // Rejection citing nonexistent file downgraded to uncertain
    expect(rh5.state).toBe('uncertain');
    expect(rh5.confidence).toBe('low');
    expect(rh5.evidenceReferences).toHaveLength(0);

    // Repeated-run comparison produces identical resolutions & findings
    expect(run2.riskHypothesisResolutions).toEqual(
      run1.riskHypothesisResolutions,
    );
    expect(run2.findings.map((f) => f.id)).toEqual(
      run1.findings.map((f) => f.id),
    );
  });

  it('S1-Score-Semantics: enforces 45% rubric weight validity threshold, separates code score from verification coverage, and prevents AI dimension-routing score swings', async () => {
    const { scoreDecisionEvaluation, MINIMUM_SCORE_WEIGHT_THRESHOLD } =
      await import('../src/modules/decision-engine/scoring-model');

    expect(MINIMUM_SCORE_WEIGHT_THRESHOLD).toBe(0.45);
    const baseBundle = makeBundle();

    const highImpactReport = {
      repositoryId: 'repo-1',
      headCommitSha: 'abcdef1234567',
      maxDepth: 2,
      changedFiles: ['src/a.ts'],
      changedSymbols: ['fnA'],
      impactedItems: [],
      impactedTests: [],
      affectedComponents: ['core', 'api'],
      summary: {
        changedFilesCount: 1,
        impactedFilesCount: 10,
        impactedTestsCount: 0,
        affectedComponentsCount: 2,
        highImpactCount: 9,
        mediumImpactCount: 1,
        lowImpactCount: 0,
      },
    };

    // 1. 10% evaluated weight with change_risk = 40 -> overall score not published
    const tenPctRisk40 = scoreDecisionEvaluation({
      findings: [],
      contextBundle: baseBundle,
      impactReport: highImpactReport,
      aiChangeSummaryUsed: true,
      aiBehavioralReasoningUsed: true,
    });
    expect(tenPctRisk40.scoreSummary.evaluatedWeightRatio).toBe(0.1);
    expect(tenPctRisk40.scoreSummary.scoreStatus).toBe('not_scored');
    expect(tenPctRisk40.score).toBeNull();
    expect(
      tenPctRisk40.dimensionAssessments.find((d) => d.dimension === 'change_risk')
        ?.score,
    ).toBe(40);
    expect(tenPctRisk40.recommendation).toBe('needs_review');

    // 2. 10% evaluated weight with change_risk = 100 -> overall score still not published
    const tenPctRisk100 = scoreDecisionEvaluation({
      findings: [],
      contextBundle: baseBundle,
      aiChangeSummaryUsed: true,
      aiBehavioralReasoningUsed: true,
    });
    expect(tenPctRisk100.scoreSummary.evaluatedWeightRatio).toBe(0.1);
    expect(tenPctRisk100.scoreSummary.scoreStatus).toBe('not_scored');
    expect(tenPctRisk100.score).toBeNull();
    expect(
      tenPctRisk100.dimensionAssessments.find((d) => d.dimension === 'change_risk')
        ?.score,
    ).toBe(100);
    expect(tenPctRisk100.recommendation).toBe('needs_review');

    // 3. Sufficient evaluated weight (>= 45% + execution) -> published score; capped at 74 without tests
    const sufficientNoTests = scoreDecisionEvaluation({
      findings: [],
      contextBundle: baseBundle,
      deterministicChecks: [
        { name: 'build', category: 'build', passed: true, summary: 'Built' },
        { name: 'lint', category: 'lint', passed: true, summary: 'Clean' },
      ],
      aiChangeSummaryUsed: true,
      aiBehavioralReasoningUsed: true,
    });
    expect(sufficientNoTests.scoreSummary.evaluatedWeightRatio).toBe(0.5); // tech 0.25 + quality 0.15 + risk 0.10
    expect(sufficientNoTests.scoreSummary.scoreStatus).toBe('scored');
    expect(sufficientNoTests.score).toBe(74); // capped at 74 because sufficientForApproval=false
    expect(sufficientNoTests.evaluationCoverage.test).toBe(false);
    expect(sufficientNoTests.evaluationCoverage.testExecutionState).toBe('not_executed');
    expect(sufficientNoTests.recommendation).toBe('needs_review');

    // 4 & 5 & 6 & 7: Findings in null dimensions remain visible and drive recommendation gates independently of composite score
    const confirmedCriticalOnNullDim = scoreDecisionEvaluation({
      findings: [
        {
          id: 'det-secret:a.ts:5',
          dimension: 'technical_correctness',
          classification: 'confirmed_finding',
          severity: 'critical',
          confidence: 'high',
          title: 'Confirmed hardcoded secret',
          description: 'API key committed',
          whyItMatters: 'Credential compromise',
          evidence: [],
          origin: 'deterministic',
        },
      ],
      contextBundle: baseBundle,
    });
    expect(confirmedCriticalOnNullDim.score).toBeNull();
    expect(confirmedCriticalOnNullDim.blockerOverrideApplied).toBe(true);
    expect(confirmedCriticalOnNullDim.recommendation).toBe('request_changes');
    expect(
      confirmedCriticalOnNullDim.dimensionAssessments.find(
        (d) => d.dimension === 'technical_correctness',
      )?.rationale,
    ).toContain('1 concern(s)');

    const unresolvedCriticalOnNullDim = scoreDecisionEvaluation({
      findings: [
        {
          id: 'ai:crit:1',
          dimension: 'logic_behavior',
          classification: 'potential_concern',
          severity: 'critical',
          confidence: 'high',
          title: 'Possible auth bypass',
          description: 'Needs check',
          whyItMatters: 'Security',
          evidence: [],
          origin: 'ai_reasoned',
        },
      ],
      contextBundle: baseBundle,
      deterministicChecks: [
        { name: 'build', category: 'build', passed: true, summary: 'Built' },
        { name: 'lint', category: 'lint', passed: true, summary: 'Clean' },
        { name: 'test', category: 'test', passed: true, summary: 'Passed' },
      ],
      aiChangeSummaryUsed: true,
      aiBehavioralReasoningUsed: true,
    });
    expect(unresolvedCriticalOnNullDim.recommendation).toBe('needs_review');

    // 8. AI dimension-routing variation (change_risk vs technical_correctness) cannot swing overall composite score
    const routedToRisk = scoreDecisionEvaluation({
      findings: [
        {
          id: 'ai:var:1',
          dimension: 'change_risk',
          classification: 'potential_concern',
          severity: 'medium',
          confidence: 'medium',
          title: 'Date conversion check',
          description: 'Client date shift',
          whyItMatters: 'Off-by-one day',
          evidence: [],
          origin: 'ai_reasoned',
        },
      ],
      contextBundle: baseBundle,
      impactReport: highImpactReport,
      aiChangeSummaryUsed: true,
      aiBehavioralReasoningUsed: true,
    });
    const routedToTech = scoreDecisionEvaluation({
      findings: [
        {
          id: 'ai:var:1',
          dimension: 'technical_correctness',
          classification: 'potential_concern',
          severity: 'medium',
          confidence: 'medium',
          title: 'Date conversion check',
          description: 'Client date shift',
          whyItMatters: 'Off-by-one day',
          evidence: [],
          origin: 'ai_reasoned',
        },
      ],
      contextBundle: baseBundle,
      impactReport: highImpactReport,
      aiChangeSummaryUsed: true,
      aiBehavioralReasoningUsed: true,
    });
    expect(routedToRisk.score).toBeNull();
    expect(routedToTech.score).toBeNull();
    expect(routedToRisk.recommendation).toBe('needs_review');
    expect(routedToTech.recommendation).toBe('needs_review');
    expect(
      routedToRisk.dimensionAssessments.find((d) => d.dimension === 'change_risk')
        ?.score,
    ).toBe(30);
    expect(
      routedToTech.dimensionAssessments.find((d) => d.dimension === 'change_risk')
        ?.score,
    ).toBe(40);
  });

  it('S1-Scoring-Integrity: normalizes AI dimension routing deterministically through DecisionEngine, fixes business_compliance rationale, and verifies 0.44/0.45 boundary and null-dimension gates', async () => {
    const { BehavioralReasoningService } = await import(
      '../src/modules/decision-engine/behavioral-reasoning.service'
    );
    const { scoreDecisionEvaluation } = await import(
      '../src/modules/decision-engine/scoring-model'
    );

    const buildTestBundle = (quality: 'limited' | 'rich' = 'limited') =>
      makeBundle({
        contextQuality: quality,
        items: [
          {
            id: 'diff-s1i',
            sourceType: 'pr_diff',
            sourceId: 'src/resignations.controller.ts',
            filePath: 'src/resignations.controller.ts',
            explicitOrInferred: 'explicit',
            retrievalReason: 'Changed endpoint',
            commitSha: 's1integritysha',
            reliability: 'high',
            priorityScore: 100,
            estimatedTokens: 40,
            content: '@@ -1,2 +1,2 @@\n+[Authorize(Roles = "Manager,HR,Admin")]',
          },
          {
            id: 'caller-s1i',
            sourceType: 'caller',
            sourceId: 'src/caller.ts',
            filePath: 'src/caller.ts',
            explicitOrInferred: 'explicit',
            retrievalReason: 'Caller',
            commitSha: 's1integritysha',
            reliability: 'high',
            priorityScore: 80,
            estimatedTokens: 20,
            content: 'export function callTeam() {}',
          },
        ],
      });

    const fullChecks = [
      { name: 'build', category: 'build' as const, passed: true, summary: 'Built' },
      { name: 'test', category: 'test' as const, passed: true, summary: 'Passed' },
    ];

    const runWithAiDimension = async (
      rawDimension: 'business_compliance' | 'technical_correctness' | 'change_risk',
      focusArea: 'security_authorization' | 'caller_contract_compatibility',
      title: string,
      description: string,
    ) => {
      const mockAi = {
        isAvailable: () => true,
        reasonStructured: jest.fn(async (req: AiReasoningRequest) => {
          if (req.systemPrompt.includes('senior software engineer analyzing a Pull Request')) {
            return {
              provider: 'openai_compatible',
              model: 'mock-s1i',
              data: {
                technicalSummary: 'Updates endpoint.',
                inferredIntent: 'Expand roles.',
                intentAlignment: 'aligned',
                intentAlignmentRationale: 'Matches.',
                modifiedContracts: [],
                importantChanges: [],
                riskHypotheses: [],
                knowledgeGaps: [],
              },
            };
          }
          if (req.systemPrompt.includes('security, and data-integrity')) {
            return {
              provider: 'openai_compatible',
              model: 'mock-s1i',
              data: {
                findings: [
                  {
                    focusArea,
                    dimension: rawDimension,
                    severity: 'high',
                    confidence: 'high',
                    title,
                    description,
                    whyItMatters: 'Access control or blast-radius risk.',
                    filePath: 'src/resignations.controller.ts',
                    startLine: 1,
                    explanation: 'Observed in diff.',
                  },
                ],
                hypothesisResolutions: [],
              },
            };
          }
          return {
            provider: 'openai_compatible',
            model: 'mock-s1i',
            data: { findings: [], hypothesisResolutions: [] },
          };
        }),
      } as unknown as AiService;

      const engine = new DecisionEngineService(
        mockAi,
        {} as ContextEngineService,
        {} as ImpactAnalysisService,
        undefined,
        new ChangeUnderstandingService(mockAi),
        new BehavioralReasoningService(mockAi),
      );
      return engine.evaluate({
        contextBundle: buildTestBundle('limited'),
        deterministicChecks: fullChecks,
      });
    };

    // 1a. business_compliance vs technical_correctness for same security/RBAC finding -> identical score & normalized dimension
    const authAsBiz = await runWithAiDimension(
      'business_compliance',
      'security_authorization',
      'Manager endpoint role expansion',
      'Expanded role permission attribute without handler ownership check.',
    );
    const authAsTech = await runWithAiDimension(
      'technical_correctness',
      'security_authorization',
      'Manager endpoint role expansion',
      'Expanded role permission attribute without handler ownership check.',
    );
    expect(authAsBiz.score).toBe(authAsTech.score);
    expect(
      authAsBiz.findings.find((f) => f.origin === 'ai_reasoned')?.dimension,
    ).toBe('technical_correctness');
    expect(
      authAsTech.findings.find((f) => f.origin === 'ai_reasoned')?.dimension,
    ).toBe('technical_correctness');
    expect(authAsBiz.recommendation).toBe('needs_review');

    // 1b. business_compliance vs change_risk for same cross-module blast-radius finding -> identical score & normalized dimension
    const riskAsBiz = await runWithAiDimension(
      'business_compliance',
      'caller_contract_compatibility',
      'Transitive blast radius across affected components',
      'Shared DTO shift touches multiple affected components.',
    );
    const riskAsChangeRisk = await runWithAiDimension(
      'change_risk',
      'caller_contract_compatibility',
      'Transitive blast radius across affected components',
      'Shared DTO shift touches multiple affected components.',
    );
    expect(riskAsBiz.score).toBe(riskAsChangeRisk.score);
    expect(
      riskAsBiz.findings.find((f) => f.origin === 'ai_reasoned')?.dimension,
    ).toBe('change_risk');
    expect(
      riskAsChangeRisk.findings.find((f) => f.origin === 'ai_reasoned')?.dimension,
    ).toBe('change_risk');

    // 1c. Valid finding whose dimension genuinely changes its scoring meaning (rich business_compliance weight 0.10 vs technical_correctness weight 0.25)
    const richComplianceScore = scoreDecisionEvaluation({
      findings: [
        {
          id: 'ai:rich:biz',
          dimension: 'business_compliance',
          classification: 'potential_concern',
          severity: 'high',
          confidence: 'high',
          title: 'Violates retention SLA rule 4',
          description: 'Spec requires 7-day purge window.',
          whyItMatters: 'SLA violation.',
          evidence: [],
          origin: 'ai_reasoned',
        },
      ],
      contextBundle: buildTestBundle('rich'),
      deterministicChecks: fullChecks,
      aiChangeSummaryUsed: true,
      aiBehavioralReasoningUsed: true,
    });
    const richTechScore = scoreDecisionEvaluation({
      findings: [
        {
          id: 'ai:rich:tech',
          dimension: 'technical_correctness',
          classification: 'potential_concern',
          severity: 'high',
          confidence: 'high',
          title: 'SQL injection via concatenated filter',
          description: 'Raw filter string interpolated.',
          whyItMatters: 'Arbitrary SQL execution.',
          evidence: [],
          origin: 'ai_reasoned',
        },
      ],
      contextBundle: buildTestBundle('rich'),
      deterministicChecks: fullChecks,
      aiChangeSummaryUsed: true,
      aiBehavioralReasoningUsed: true,
    });
    expect(richComplianceScore.score).not.toBe(richTechScore.score);
    expect(
      richComplianceScore.dimensionAssessments.find(
        (d) => d.dimension === 'business_compliance',
      )?.score,
    ).toBe(80);
    expect(
      richTechScore.dimensionAssessments.find(
        (d) => d.dimension === 'technical_correctness',
      )?.score,
    ).toBe(80);

    // 2. Business compliance dimension rationale cases (insufficient context)
    const bizZeroConcerns = scoreDecisionEvaluation({
      findings: [],
      contextBundle: buildTestBundle('limited'),
    });
    expect(
      bizZeroConcerns.dimensionAssessments.find(
        (d) => d.dimension === 'business_compliance',
      ),
    ).toEqual({
      dimension: 'business_compliance',
      status: 'not_evaluated',
      score: null,
      rationale:
        'Not evaluated: no linked business requirement or acceptance criteria available (no requirement verification performed).',
    });

    const bizOneConcern = scoreDecisionEvaluation({
      findings: [
        {
          id: 'det-policy:1',
          dimension: 'business_compliance',
          classification: 'potential_concern',
          severity: 'medium',
          confidence: 'high',
          title: 'Policy check concern',
          description: 'Rule flag',
          whyItMatters: 'Compliance',
          evidence: [],
          origin: 'deterministic',
        },
      ],
      contextBundle: buildTestBundle('limited'),
    });
    const bizOneDim = bizOneConcern.dimensionAssessments.find(
      (d) => d.dimension === 'business_compliance',
    );
    expect(bizOneDim?.status).toBe('not_evaluated');
    expect(bizOneDim?.score).toBeNull();
    expect(bizOneDim?.rationale).toContain('1 actionable concern(s)');

    const bizMultiWithCritical = scoreDecisionEvaluation({
      findings: [
        {
          id: 'det-policy:1',
          dimension: 'business_compliance',
          classification: 'potential_concern',
          severity: 'medium',
          confidence: 'high',
          title: 'Policy flag 1',
          description: 'Rule flag',
          whyItMatters: 'Compliance',
          evidence: [],
          origin: 'deterministic',
        },
        {
          id: 'det-policy:2',
          dimension: 'business_compliance',
          classification: 'potential_concern',
          severity: 'critical',
          confidence: 'high',
          title: 'Critical compliance concern',
          description: 'Critical rule flag',
          whyItMatters: 'Regulatory breach',
          evidence: [],
          origin: 'deterministic',
        },
      ],
      contextBundle: buildTestBundle('limited'),
      deterministicChecks: fullChecks,
      aiChangeSummaryUsed: true,
      aiBehavioralReasoningUsed: true,
    });
    const bizMultiDim = bizMultiWithCritical.dimensionAssessments.find(
      (d) => d.dimension === 'business_compliance',
    );
    expect(bizMultiDim?.status).toBe('not_evaluated');
    expect(bizMultiDim?.score).toBeNull();
    expect(bizMultiDim?.rationale).toContain('2 actionable concern(s)');
    expect(bizMultiWithCritical.recommendation).toBe('needs_review');

    // 3a. Exact 0.44 vs 0.45 weight boundary
    const boundary44 = scoreDecisionEvaluation({
      findings: [],
      contextBundle: buildTestBundle('limited'),
      deterministicChecks: [
        { name: 'build', category: 'build', passed: true, summary: 'Built' },
      ],
      config: {
        weights: {
          technical_correctness: 0.34,
          change_risk: 0.1,
          logic_behavior: 0.2,
          code_quality: 0.16,
          test_confidence: 0.1,
          business_compliance: 0.1,
        },
      },
    });
    expect(boundary44.scoreSummary.evaluatedWeightRatio).toBe(0.44);
    expect(boundary44.scoreSummary.scoreStatus).toBe('not_scored');
    expect(boundary44.score).toBeNull();

    const boundary45 = scoreDecisionEvaluation({
      findings: [],
      contextBundle: buildTestBundle('limited'),
      deterministicChecks: [
        { name: 'build', category: 'build', passed: true, summary: 'Built' },
      ],
      config: {
        weights: {
          technical_correctness: 0.35,
          change_risk: 0.1,
          logic_behavior: 0.2,
          code_quality: 0.15,
          test_confidence: 0.1,
          business_compliance: 0.1,
        },
      },
    });
    expect(boundary45.scoreSummary.evaluatedWeightRatio).toBe(0.45);
    expect(boundary45.scoreSummary.scoreStatus).toBe('scored');
    expect(boundary45.score).toBe(74); // capped because sufficientForApproval=false

    // 3b. score = null with eligible approve recommendation (only test + diff = 0.30 < 0.45)
    const unscoredApprove = scoreDecisionEvaluation({
      findings: [],
      contextBundle: buildTestBundle('limited'),
      deterministicChecks: [
        { name: 'test', category: 'test', passed: true, summary: 'Passed' },
      ],
    });
    expect(unscoredApprove.scoreSummary.evaluatedWeightRatio).toBe(0.3);
    expect(unscoredApprove.scoreSummary.scoreStatus).toBe('not_scored');
    expect(unscoredApprove.score).toBeNull();
    expect(unscoredApprove.evaluationCoverage.sufficientForApproval).toBe(true);
    expect(unscoredApprove.recommendation).toBe('approve');

    // 3c. Unresolved critical concern assigned to a truly null/unevaluated dimension (technical_correctness when build=false, test=true)
    const criticalOnNullTechDim = scoreDecisionEvaluation({
      findings: [
        {
          id: 'det-eval:src/resignations.controller.ts:1',
          dimension: 'technical_correctness',
          classification: 'potential_concern',
          severity: 'critical',
          confidence: 'medium',
          title: 'Dynamic code execution detected',
          description: 'eval usage',
          whyItMatters: 'Injection risk',
          evidence: [],
          origin: 'deterministic',
        },
      ],
      contextBundle: buildTestBundle('limited'),
      deterministicChecks: [
        { name: 'test', category: 'test', passed: true, summary: 'Passed' },
      ],
    });
    const nullTechDim = criticalOnNullTechDim.dimensionAssessments.find(
      (d) => d.dimension === 'technical_correctness',
    );
    expect(nullTechDim?.status).toBe('partially_evaluated');
    expect(nullTechDim?.score).toBeNull();
    expect(nullTechDim?.rationale).toContain('1 concern(s)');
    expect(criticalOnNullTechDim.recommendation).toBe('needs_review');
  });
});
