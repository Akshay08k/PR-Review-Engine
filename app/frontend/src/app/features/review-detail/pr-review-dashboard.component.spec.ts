import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { PrReviewApiService } from '../../core/pr-review-api.service';
import { PrReviewDashboardComponent } from './pr-review-dashboard.component';

describe('PrReviewDashboardComponent', () => {
  const submitSpy = jasmine.createSpy('submitFeedback').and.returnValue(
    of({
      id: 'fb-1',
      prRevisionId: 'pr-rev-1',
      repositoryId: 'repo-1',
      findingId: 'f-1',
      action: 'accepted',
      comment: 'Valid catch',
      reviewer: 'reviewer',
      createdAt: '2026-12-20T00:00:00Z',
      updatedAt: '2026-12-20T00:00:00Z',
    }),
  );

  const mockApi = {
    getReview: () =>
      of({
        id: 'rev-1',
        reviewJobId: null,
        prRevisionId: 'pr-rev-1',
        repositoryId: 'repo-1',
        headCommitSha: '1234567890abcdef',
        status: 'completed',
        contextSessionId: 'sess-1',
        contextQuality: 'limited',
        score: 82,
        recommendation: 'request_changes',
        blockerOverrideApplied: true,
        changeSummary: {
          changedFilesCount: 1,
          changedFiles: ['src/config.ts'],
          contextQuality: 'limited',
          affectedComponents: ['config'],
          impactedFilesCount: 1,
          impactedTestsCount: 1,
          prIntent: 'PR #42: Update config',
          scoreSummary: {
            scoreStatus: 'scored' as const,
            score: 82,
            isCompositeMeaningful: false,
            evaluatedWeightRatio: 0.35,
            minimumWeightThreshold: 0.45,
            cappedByMissingExecution: true,
            explanation: 'Score is secondary (only 35% weighted dimensions evaluated; execution missing).',
          },
          evidenceCalibration: {
            totalAiCandidates: 3,
            verifiedCount: 1,
            downgradedCount: 1,
            rejectedCount: 1,
            promotedCriticalCount: 0,
            rejectedCandidates: [
              {
                title: 'Hallucinated line bug',
                filePath: 'src/config.ts',
                reason: 'Out of bounds line',
              },
            ],
          },
          aiUnderstanding: {
            source: 'ai',
            technicalSummary: 'Updated config loader to read environment overrides.',
            inferredIntent: 'Replace static defaults with environment-backed settings.',
            intentAlignment: 'aligned',
            intentAlignmentRationale: 'Code changes match PR title.',
            modifiedContracts: [
              {
                area: 'config',
                name: 'loadConfig',
                changeSummary: 'Reads optional env override.',
                filePaths: ['src/config.ts'],
              },
            ],
            importantChanges: [
              {
                title: 'Env override lookup',
                filePath: 'src/config.ts',
                summary: 'Reads process.env before fallback.',
              },
            ],
            riskHypotheses: ['Missing env fallback could yield empty string.'],
            knowledgeGaps: ['Runtime deployment env values not verified.'],
          },
          riskHypothesisResolutions: [
            {
              hypothesisId: 'RH-1',
              hypothesis: 'Missing env fallback could yield empty string.',
              state: 'uncertain' as const,
              confidence: 'medium' as const,
              changedSymbols: ['loadConfig'],
              impactedSymbols: ['loadConfig'],
              impactedFiles: ['src/app.ts'],
              evidenceReferences: [
                {
                  filePath: 'src/config.ts',
                  startLine: 1,
                  explanation: 'Fallback reads optional env override.',
                },
              ],
              resultingFindingIds: ['f-1'],
              verificationQuestions: ['Are production env defaults populated?'],
              rationale: 'Requires deployment config confirmation.',
            },
          ],
        },
        impactReport: {
          repositoryId: 'repo-1',
          headCommitSha: '1234567890abcdef',
          maxDepth: 2,
          changedFiles: ['src/config.ts'],
          changedSymbols: ['loadConfig'],
          impactedItems: [
            {
              filePath: 'src/app.ts',
              component: 'app',
              impactScore: 85,
              impactLevel: 'high',
              distance: 1,
              isTestFile: false,
              reasons: ['direct_caller'],
              evidence: [],
              explanation: 'src/app.ts:4 calls loadConfig',
            },
          ],
          impactedTests: [
            {
              filePath: 'test/config.spec.ts',
              component: 'test',
              impactScore: 75,
              impactLevel: 'high',
              distance: 1,
              isTestFile: true,
              reasons: ['affected_test'],
              evidence: [],
              explanation: 'test/config.spec.ts matches src/config.ts',
            },
          ],
          affectedComponents: ['app', 'config', 'test'],
          summary: {
            changedFilesCount: 1,
            impactedFilesCount: 1,
            impactedTestsCount: 1,
            affectedComponentsCount: 3,
            highImpactCount: 1,
            mediumImpactCount: 0,
            lowImpactCount: 0,
          },
        },
        evaluationCoverage: {
          build: false,
          typecheck: false,
          lint: false,
          test: false,
          staticAnalysis: false,
          aiReasoning: false,
          aiChangeSummary: false,
          aiBehavioralReasoning: false,
          aiEvidenceVerification: false,
          deterministicAnalysis: true,
          executionVerification: false,
          evidenceCategories: {
            static: true,
            execution: false,
            reasoning: false,
          },
          testSuiteState: 'no_test_suite_positively_identified' as const,
          testExecutionState: 'not_attempted' as const,
          diffPatternScan: true,
          impactGraphAnalysis: true,
          sufficientForApproval: false,
          missingVerificationAreas: ['build/typecheck execution'],
        },
        dimensionAssessments: [
          {
            dimension: 'technical_correctness',
            status: 'evaluated',
            score: 50,
            rationale: '1 finding(s) affected this dimension.',
          },
          {
            dimension: 'logic_behavior',
            status: 'partially_evaluated',
            score: null,
            rationale: 'Partially evaluated (diff pattern scan only).',
          },
          {
            dimension: 'business_compliance',
            status: 'not_evaluated',
            score: null,
            rationale: 'No linked business requirement.',
          },
        ],
        findings: [
          {
            id: 'f-1',
            dimension: 'technical_correctness',
            classification: 'confirmed_finding',
            severity: 'critical',
            confidence: 'high',
            title: 'Hardcoded secret',
            description: 'API key found in diff',
            whyItMatters: 'Exposes credentials',
            suggestedFix: 'Move API key to secret manager / environment variable.',
            verificationQuestion: 'Has the leaked credential been rotated?',
            evidenceVerification: {
              status: 'verified' as const,
              fileExists: true,
              lineRangeValid: true,
              snippetMatched: true,
              symbolVerified: 'not_applicable' as const,
              notes: ['Verified against src/config.ts'],
            },
            evidence: [
              {
                sourceType: 'pr_diff',
                filePath: 'src/config.ts',
                startLine: 2,
                explanation: 'Hardcoded credential detected',
              },
            ],
            origin: 'deterministic',
          },
        ],
        blockers: [],
        limitations: ['No linked business requirement supplied.'],
        partialFailures: [],
        aiUsed: false,
        createdAt: '2026-12-20T00:00:00Z',
        updatedAt: '2026-12-20T00:00:00Z',
      }),
    listFeedback: () => of([]),
    submitFeedback: submitSpy,
    enqueueReview: jasmine.createSpy('enqueueReview').and.returnValue(
      of({
        id: 'job-rev-1',
        prRevisionId: 'pr-rev-1',
        repositoryId: 'repo-1',
        headCommitSha: '1234567890abcdef',
        status: 'queued',
        attempts: 0,
        maxAttempts: 3,
        availableAt: '2026-12-20T00:00:00Z',
        lockedAt: null,
        lockedBy: null,
        payload: {},
        lastError: null,
        createdAt: '2026-12-20T00:00:00Z',
        updatedAt: '2026-12-20T00:00:00Z',
        completedAt: null,
      }),
    ),
    watchReviewJob: jasmine.createSpy('watchReviewJob').and.returnValue(
      of({
        id: 'job-rev-1',
        prRevisionId: 'pr-rev-1',
        repositoryId: 'repo-1',
        headCommitSha: '1234567890abcdef',
        status: 'completed',
        attempts: 1,
        maxAttempts: 3,
        availableAt: '2026-12-20T00:00:00Z',
        lockedAt: null,
        lockedBy: null,
        payload: {},
        lastError: null,
        createdAt: '2026-12-20T00:00:00Z',
        updatedAt: '2026-12-20T00:00:02Z',
        completedAt: '2026-12-20T00:00:02Z',
      }),
    ),
  };

  beforeEach(async () => {
    submitSpy.calls.reset();
    mockApi.enqueueReview.calls.reset();
    mockApi.watchReviewJob.calls.reset();
    await TestBed.configureTestingModule({
      imports: [PrReviewDashboardComponent],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { paramMap: convertToParamMap({ prRevisionId: 'pr-rev-1' }) },
          },
        },
        { provide: PrReviewApiService, useValue: mockApi },
      ],
    }).compileComponents();
  });

  it('renders blocker banner, findings, impact lanes, and submits feedback', () => {
    const fixture = TestBed.createComponent(PrReviewDashboardComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const text = el.textContent ?? '';

    expect(text).toContain('Critical Blocker Override Active');
    expect(text).toContain('Primary Recommendation');
    expect(text).toContain('AI Summary: Not Run');
    expect(text).toContain('Behavioral AI: Not Run');
    expect(text).toContain('Recommendation Rationale:');
    expect(text).toContain('Review Walkthrough:');
    expect(text).toContain('Env override lookup');
    expect(text).toContain('Verified Dimensions (1)');
    expect(text).toContain('Partially Verified Dimensions (1)');
    expect(text).toContain('Unverified Dimensions (1)');
    expect(text).toContain('Hallucinated line bug');
    expect(text).toContain('Direct Callers & Contracts — Review First');
    expect(text).toContain('Hardcoded secret');
    expect(text).toContain('Move API key to secret manager');
    expect(text).toContain('Has the leaked credential been rotated?');
    expect(text).toContain('src/app.ts');
    expect(text).toContain('test/config.spec.ts');
    expect(text).toContain('Evaluated · 50/100');
    expect(text).toContain('Partially Evaluated');
    expect(text).toContain('Not Evaluated');
    expect(text).toContain('Evidence Check: 1 verified, 1 downgraded, 1 rejected');
    expect(text).toContain('Evidence: verified');
    expect(text).toContain('Verification Insufficient for Auto-Approval');
    expect(text).toContain('Tests: not attempted');
    expect(text).toContain('Suite: no test suite positively identified');
    expect(text).toContain('Score is secondary (only 35% weighted dimensions evaluated; execution missing).');
    expect(text).toContain('Updated config loader to read environment overrides.');
    expect(text).toContain('Missing env fallback could yield empty string.');
    expect(text).toContain('Risk Hypothesis Resolutions:');
    expect(text).toContain('RH-1');
    expect(text).toContain('Confidence: medium');

    const rerunBtn = el.querySelector('.top-bar .btn-secondary') as HTMLButtonElement;
    rerunBtn.click();
    fixture.detectChanges();
    expect(mockApi.enqueueReview).toHaveBeenCalledWith('pr-rev-1', {
      forceRecompute: true,
    });
    expect(mockApi.watchReviewJob).toHaveBeenCalledWith('job-rev-1');

    const acceptBtn = el.querySelector('.feedback-buttons .btn-success') as HTMLButtonElement;
    acceptBtn.click();
    fixture.detectChanges();

    expect(submitSpy).toHaveBeenCalledWith('pr-rev-1', {
      findingId: 'f-1',
      action: 'accepted',
      comment: '',
    });
    expect(el.textContent).toContain('Saved: accepted');
  });

  it('displays Not scored instead of change_risk fallback when rubric coverage is insufficient', () => {
    const getReviewSpy = jasmine.createSpy('getReview').and.returnValue(
      of({
        id: 'rev-unscored',
        reviewJobId: null,
        prRevisionId: 'pr-rev-unscored',
        repositoryId: 'repo-1',
        headCommitSha: 'abcdef999',
        status: 'completed',
        contextSessionId: 'sess-unscored',
        contextQuality: 'limited',
        score: null,
        recommendation: 'needs_review',
        blockerOverrideApplied: false,
        changeSummary: {
          changedFilesCount: 8,
          changedFiles: ['Backend/HRMS/Controllers/ResignationsController.cs'],
          contextQuality: 'limited',
          affectedComponents: ['api', 'ui'],
          impactedFilesCount: 10,
          impactedTestsCount: 0,
          scoreSummary: {
            scoreStatus: 'not_scored' as const,
            score: null,
            isCompositeMeaningful: false,
            evaluatedWeightRatio: 0.1,
            minimumWeightThreshold: 0.45,
            cappedByMissingExecution: true,
            unscoredReason:
              'Overall score withheld (Not scored): no execution checks ran and only 10% of weighted rubric dimensions (threshold 45%) could be scored.',
            explanation:
              'Overall score withheld (Not scored): no execution checks ran.',
          },
        },
        impactReport: null,
        evaluationCoverage: {
          build: false,
          typecheck: false,
          lint: false,
          test: false,
          staticAnalysis: false,
          aiReasoning: true,
          aiChangeSummary: true,
          aiBehavioralReasoning: true,
          aiEvidenceVerification: true,
          deterministicAnalysis: true,
          executionVerification: false,
          testSuiteState: 'no_test_suite_positively_identified' as const,
          testExecutionState: 'not_attempted' as const,
          diffPatternScan: true,
          impactGraphAnalysis: true,
          sufficientForApproval: false,
          missingVerificationAreas: ['build/typecheck execution', 'automated test execution'],
        },
        dimensionAssessments: [
          {
            dimension: 'change_risk',
            status: 'evaluated' as const,
            score: 40,
            rationale: 'Evaluated from structural dependency distance.',
          },
          {
            dimension: 'technical_correctness',
            status: 'partially_evaluated' as const,
            score: null,
            rationale: 'Partially evaluated (no build/typecheck).',
          },
        ],
        findings: [],
        blockers: [],
        limitations: [],
        partialFailures: [],
        contextQualitySummary: 'limited',
        aiUsed: true,
        createdAt: '2026-12-27T00:00:00Z',
        updatedAt: '2026-12-27T00:00:00Z',
      }),
    );

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [PrReviewDashboardComponent],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: convertToParamMap({ prRevisionId: 'pr-rev-unscored' }),
            },
          },
        },
        {
          provide: PrReviewApiService,
          useValue: {
            ...mockApi,
            getReview: getReviewSpy,
            listFeedback: () => of([]),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(PrReviewDashboardComponent);
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Not scored');
    expect(text).toContain('10% weight');
    expect(text).toContain('Score Validity (10% of rubric evaluated; 45% threshold)');
    expect(text).toContain('Evaluated · 40/100');
    expect(text).not.toContain('Score40/100');
    expect(text).not.toContain('null/100');
  });
});
