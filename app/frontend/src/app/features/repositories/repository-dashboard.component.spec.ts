import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { PrReviewApiService } from '../../core/pr-review-api.service';
import { RepositoryDashboardComponent } from './repository-dashboard.component';

describe('RepositoryDashboardComponent', () => {
  const mockApi = {
    listRepositories: () =>
      of([
        {
          id: 'repo-1',
          name: 'billing-service',
          rootPath: '/repos/billing',
          defaultBranch: 'main',
          createdAt: '2026-12-20T00:00:00Z',
          updatedAt: '2026-12-20T00:00:00Z',
        },
      ]),
    listRepositoryRevisions: () =>
      of([
        {
          id: 'rrev-1',
          repositoryId: 'repo-1',
          commitSha: 'abcdef1234567890',
          branchName: 'main',
          commitMessage: 'Initial commit',
          committedAt: '2026-12-20T00:00:00Z',
          scannedAt: '2026-12-20T00:01:00Z',
          indexedAt: '2026-12-20T00:02:00Z',
          fileCount: 12,
        },
      ]),
    listPullRequests: () =>
      of([
        {
          pullRequest: {
            id: 'pr-1',
            repositoryId: 'repo-1',
            provider: 'github',
            externalPrNumber: 42,
            title: 'Fix tax rounding',
            description: '',
            author: 'alice',
            sourceBranch: 'fix/rounding',
            targetBranch: 'main',
            status: 'open',
            latestHeadSha: '1234567890abcdef',
            createdAt: '2026-12-20T00:00:00Z',
            updatedAt: '2026-12-20T00:00:00Z',
          },
          latestRevision: {
            id: 'pr-rev-1',
            pullRequestId: 'pr-1',
            baseCommitSha: 'abcdef1234567890',
            headCommitSha: '1234567890abcdef',
            lifecycleState: 'active',
            changedFileCount: 2,
            createdAt: '2026-12-20T00:00:00Z',
          },
        },
      ]),
    listReviewsForRepository: () => of([]),
    enqueueReview: jasmine.createSpy('enqueueReview').and.returnValue(
      of({
        id: 'job-1',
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
        id: 'job-1',
        prRevisionId: 'pr-rev-1',
        repositoryId: 'repo-1',
        headCommitSha: '1234567890abcdef',
        status: 'running',
        attempts: 1,
        maxAttempts: 3,
        availableAt: '2026-12-20T00:00:00Z',
        lockedAt: '2026-12-20T00:00:01Z',
        lockedBy: 'worker-1',
        payload: {},
        lastError: null,
        createdAt: '2026-12-20T00:00:00Z',
        updatedAt: '2026-12-20T00:00:01Z',
        completedAt: null,
      }),
    ),
  };

  beforeEach(async () => {
    mockApi.enqueueReview.calls.reset();
    mockApi.watchReviewJob.calls.reset();
    await TestBed.configureTestingModule({
      imports: [RepositoryDashboardComponent],
      providers: [
        provideRouter([]),
        { provide: PrReviewApiService, useValue: mockApi },
      ],
    }).compileComponents();
  });

  it('renders repositories, indexing status, and pull requests and triggers async review jobs', () => {
    const fixture = TestBed.createComponent(RepositoryDashboardComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const text = el.textContent ?? '';
    expect(text).toContain('billing-service');
    expect(text).toContain('Indexed');
    expect(text).toContain('#42');
    expect(text).toContain('Fix tax rounding');

    const runBtn = el.querySelector('.pr-actions .btn-primary') as HTMLButtonElement;
    runBtn.click();
    fixture.detectChanges();

    expect(mockApi.enqueueReview).toHaveBeenCalledWith('pr-rev-1');
    expect(mockApi.watchReviewJob).toHaveBeenCalledWith('job-1');
    expect(el.textContent).toContain('Job running (attempt 1/3)');
  });

  it('displays Not scored for new unscored reviews and integer score for historical reviews', () => {
    const pullRequestsSpy = jasmine.createSpy('listPullRequests').and.returnValue(
      of([
        {
          pullRequest: {
            id: 'pr-new',
            repositoryId: 'repo-1',
            provider: 'github',
            externalPrNumber: 101,
            title: 'Unscored PR',
            description: '',
            author: 'alice',
            sourceBranch: 'feat/new',
            targetBranch: 'main',
            status: 'open',
            latestHeadSha: 'sha-new',
            createdAt: '2026-12-27T00:00:00Z',
            updatedAt: '2026-12-27T00:00:00Z',
          },
          latestRevision: {
            id: 'rev-new',
            pullRequestId: 'pr-new',
            baseCommitSha: 'base',
            headCommitSha: 'sha-new',
            lifecycleState: 'active',
            changedFileCount: 2,
            createdAt: '2026-12-27T00:00:00Z',
          },
        },
        {
          pullRequest: {
            id: 'pr-hist',
            repositoryId: 'repo-1',
            provider: 'github',
            externalPrNumber: 100,
            title: 'Historical PR',
            description: '',
            author: 'bob',
            sourceBranch: 'feat/hist',
            targetBranch: 'main',
            status: 'open',
            latestHeadSha: 'sha-hist',
            createdAt: '2026-12-25T00:00:00Z',
            updatedAt: '2026-12-25T00:00:00Z',
          },
          latestRevision: {
            id: 'rev-hist',
            pullRequestId: 'pr-hist',
            baseCommitSha: 'base',
            headCommitSha: 'sha-hist',
            lifecycleState: 'active',
            changedFileCount: 2,
            createdAt: '2026-12-25T00:00:00Z',
          },
        },
      ]),
    );
    const listReviewsSpy = jasmine.createSpy('listReviewsForRepository').and.returnValue(
      of([
        {
          id: 'r-new',
          reviewJobId: null,
          prRevisionId: 'rev-new',
          repositoryId: 'repo-1',
          headCommitSha: 'sha-new',
          status: 'completed',
          contextSessionId: null,
          contextQuality: 'limited',
          score: null,
          recommendation: 'needs_review',
          blockerOverrideApplied: false,
          changeSummary: {
            changedFilesCount: 2,
            changedFiles: ['a.ts'],
            contextQuality: 'limited',
            affectedComponents: [],
            impactedFilesCount: 0,
            impactedTestsCount: 0,
            scoreSummary: {
              scoreStatus: 'not_scored',
              score: null,
              isCompositeMeaningful: false,
              evaluatedWeightRatio: 0.1,
              minimumWeightThreshold: 0.45,
              cappedByMissingExecution: true,
              explanation: 'Not scored',
            },
          },
          impactReport: null,
          dimensionAssessments: [],
          findings: [],
          blockers: [],
          limitations: [],
          partialFailures: [],
          contextQualitySummary: 'limited',
          aiUsed: true,
          createdAt: '2026-12-27T00:00:00Z',
          updatedAt: '2026-12-27T00:00:00Z',
        },
        {
          id: 'r-hist',
          reviewJobId: null,
          prRevisionId: 'rev-hist',
          repositoryId: 'repo-1',
          headCommitSha: 'sha-hist',
          status: 'completed',
          contextSessionId: null,
          contextQuality: 'limited',
          score: 81,
          recommendation: 'needs_review',
          blockerOverrideApplied: false,
          changeSummary: {
            changedFilesCount: 2,
            changedFiles: ['b.ts'],
            contextQuality: 'limited',
            affectedComponents: [],
            impactedFilesCount: 0,
            impactedTestsCount: 0,
          },
          impactReport: null,
          dimensionAssessments: [],
          findings: [],
          blockers: [],
          limitations: [],
          partialFailures: [],
          contextQualitySummary: 'limited',
          aiUsed: true,
          createdAt: '2026-12-25T00:00:00Z',
          updatedAt: '2026-12-25T00:00:00Z',
        },
      ]),
    );

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [RepositoryDashboardComponent],
      providers: [
        provideRouter([]),
        {
          provide: PrReviewApiService,
          useValue: {
            ...mockApi,
            listPullRequests: pullRequestsSpy,
            listReviewsForRepository: listReviewsSpy,
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(RepositoryDashboardComponent);
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Not scored · needs_review');
    expect(text).toContain('81/100 · needs_review');
    expect(text).not.toContain('null/100');
  });
});
