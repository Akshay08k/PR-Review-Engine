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
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RepositoryDashboardComponent],
      providers: [
        provideRouter([]),
        { provide: PrReviewApiService, useValue: mockApi },
      ],
    }).compileComponents();
  });

  it('renders repositories, indexing status, and pull requests', () => {
    const fixture = TestBed.createComponent(RepositoryDashboardComponent);
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('billing-service');
    expect(text).toContain('Indexed');
    expect(text).toContain('#42');
    expect(text).toContain('Fix tax rounding');
  });
});
