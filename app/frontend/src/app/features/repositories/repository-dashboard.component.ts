import { CommonModule } from '@angular/common';
import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { forkJoin } from 'rxjs';
import {
  PersistedPrReviewRecord,
  PullRequestWithLatestRevision,
  RepositoryRecord,
  RepositoryRevisionRecord,
  ReviewJobRecord,
} from '../../core/api.models';
import { PrReviewApiService } from '../../core/pr-review-api.service';

@Component({
  selector: 'app-repository-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './repository-dashboard.component.html',
  styleUrl: './repository-dashboard.component.scss',
})
export class RepositoryDashboardComponent implements OnInit {
  private readonly api = inject(PrReviewApiService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  repositories: RepositoryRecord[] = [];
  selectedRepo: RepositoryRecord | null = null;
  revisions: RepositoryRevisionRecord[] = [];
  pullRequests: PullRequestWithLatestRevision[] = [];
  reviewsByRevisionId = new Map<string, PersistedPrReviewRecord>();
  activeJobsByRevisionId = new Map<string, ReviewJobRecord>();

  loadingRepos = false;
  loadingDetails = false;
  indexingRepoId: string | null = null;
  runningReviewRevisionId: string | null = null;
  errorMessage: string | null = null;

  showRegisterForm = false;
  newRepo = { name: '', rootPath: '', defaultBranch: 'main' };

  showIngestPrForm = false;
  newPr = {
    externalPrNumber: 1,
    title: '',
    description: '',
    author: 'developer',
    sourceBranch: '',
    targetBranch: 'main',
    baseRef: 'main',
    headRef: 'HEAD',
  };

  ngOnInit(): void {
    this.loadRepositories();
  }

  loadRepositories(): void {
    this.loadingRepos = true;
    this.errorMessage = null;
    this.api.listRepositories().subscribe({
      next: (repos) => {
        this.repositories = repos;
        this.loadingRepos = false;
        if (repos.length > 0 && !this.selectedRepo) {
          this.selectRepository(repos[0]);
        }
      },
      error: (err) => {
        this.loadingRepos = false;
        this.errorMessage =
          err?.error?.message ?? 'Failed to load registered repositories.';
      },
    });
  }

  selectRepository(repo: RepositoryRecord): void {
    this.selectedRepo = repo;
    this.loadingDetails = true;
    this.errorMessage = null;

    forkJoin({
      revisions: this.api.listRepositoryRevisions(repo.id),
      pullRequests: this.api.listPullRequests(repo.id),
      reviews: this.api.listReviewsForRepository(repo.id),
    }).subscribe({
      next: ({ revisions, pullRequests, reviews }) => {
        this.revisions = revisions;
        this.pullRequests = pullRequests;
        this.reviewsByRevisionId = new Map(
          reviews.map((r) => [r.prRevisionId, r]),
        );
        this.loadingDetails = false;
      },
      error: (err) => {
        this.loadingDetails = false;
        this.errorMessage =
          err?.error?.message ?? 'Failed to load repository details.';
      },
    });
  }

  registerRepository(): void {
    if (!this.newRepo.name.trim() || !this.newRepo.rootPath.trim()) {
      return;
    }
    this.errorMessage = null;
    this.api
      .registerRepository({
        name: this.newRepo.name.trim(),
        rootPath: this.newRepo.rootPath.trim(),
        defaultBranch: this.newRepo.defaultBranch.trim() || undefined,
      })
      .subscribe({
        next: (repo) => {
          this.showRegisterForm = false;
          this.newRepo = { name: '', rootPath: '', defaultBranch: 'main' };
          this.repositories = [
            repo,
            ...this.repositories.filter((r) => r.id !== repo.id),
          ];
          this.selectRepository(repo);
        },
        error: (err) => {
          this.errorMessage =
            err?.error?.message ?? 'Repository registration failed.';
        },
      });
  }

  indexHead(repo: RepositoryRecord): void {
    this.indexingRepoId = repo.id;
    this.errorMessage = null;
    this.api.indexRepository(repo.id, 'HEAD').subscribe({
      next: () => {
        this.indexingRepoId = null;
        this.selectRepository(repo);
      },
      error: (err) => {
        this.indexingRepoId = null;
        this.errorMessage = err?.error?.message ?? 'Indexing failed.';
      },
    });
  }

  ingestPr(): void {
    if (!this.selectedRepo || !this.newPr.title.trim()) {
      return;
    }
    this.errorMessage = null;
    this.api
      .ingestPullRequest({
        repositoryId: this.selectedRepo.id,
        externalPrNumber: Number(this.newPr.externalPrNumber),
        title: this.newPr.title.trim(),
        description: this.newPr.description.trim(),
        author: this.newPr.author.trim() || 'developer',
        sourceBranch: this.newPr.sourceBranch.trim() || this.newPr.headRef,
        targetBranch: this.newPr.targetBranch.trim() || this.newPr.baseRef,
        baseRef: this.newPr.baseRef.trim(),
        headRef: this.newPr.headRef.trim(),
      })
      .subscribe({
        next: () => {
          this.showIngestPrForm = false;
          if (this.selectedRepo) {
            this.selectRepository(this.selectedRepo);
          }
        },
        error: (err) => {
          this.errorMessage =
            err?.error?.message ?? 'Pull request ingestion failed.';
        },
      });
  }

  runOrOpenReview(prRevisionId: string): void {
    if (this.reviewsByRevisionId.has(prRevisionId)) {
      void this.router.navigate(['/reviews', prRevisionId]);
      return;
    }

    this.triggerAsyncReview(prRevisionId);
  }

  reRunReview(prRevisionId: string): void {
    this.triggerAsyncReview(prRevisionId);
  }

  private triggerAsyncReview(prRevisionId: string): void {
    this.runningReviewRevisionId = prRevisionId;
    this.errorMessage = null;
    this.api
      .enqueueReview(prRevisionId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (job) => {
          this.activeJobsByRevisionId.set(prRevisionId, job);
          this.api
            .watchReviewJob(job.id)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
              next: (polledJob) => {
                this.activeJobsByRevisionId.set(prRevisionId, polledJob);
                if (polledJob.status === 'completed') {
                  this.runningReviewRevisionId = null;
                  void this.router.navigate(['/reviews', prRevisionId]);
                } else if (polledJob.status === 'failed') {
                  this.runningReviewRevisionId = null;
                  this.errorMessage =
                    polledJob.lastError?.userMessage ??
                    polledJob.lastError?.message ??
                    'Async PR review job failed.';
                }
              },
              error: (err) => {
                this.runningReviewRevisionId = null;
                this.errorMessage =
                  err?.error?.message ?? 'Failed to poll async review job.';
              },
            });
        },
        error: (err) => {
          this.runningReviewRevisionId = null;
          this.errorMessage =
            err?.error?.message ?? 'Failed to enqueue async PR review.';
        },
      });
  }

  getActiveJob(prRevisionId?: string | null): ReviewJobRecord | undefined {
    return prRevisionId ? this.activeJobsByRevisionId.get(prRevisionId) : undefined;
  }

  get latestRevision(): RepositoryRevisionRecord | null {
    return this.revisions[0] ?? null;
  }

  getReview(prRevisionId?: string | null): PersistedPrReviewRecord | undefined {
    return prRevisionId ? this.reviewsByRevisionId.get(prRevisionId) : undefined;
  }
}
