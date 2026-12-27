import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, switchMap, takeWhile, timer } from 'rxjs';
import {
  FeedbackAction,
  PersistedPrReviewRecord,
  PullRequestWithLatestRevision,
  RepositoryRecord,
  RepositoryRevisionRecord,
  ReviewFeedbackRecord,
  ReviewJobRecord,
} from './api.models';

@Injectable({ providedIn: 'root' })
export class PrReviewApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = '/api';

  checkHealth(): Observable<{ status: string; service: string; database?: string }> {
    return this.http.get<{ status: string; service: string; database?: string }>(
      `${this.baseUrl}/health/ready`,
    );
  }

  listRepositories(): Observable<RepositoryRecord[]> {
    return this.http.get<RepositoryRecord[]>(`${this.baseUrl}/repositories`);
  }

  registerRepository(payload: {
    name: string;
    rootPath: string;
    defaultBranch?: string;
  }): Observable<RepositoryRecord> {
    return this.http.post<RepositoryRecord>(
      `${this.baseUrl}/repositories`,
      payload,
    );
  }

  indexRepository(repoId: string, ref = 'HEAD'): Observable<unknown> {
    return this.http.post(`${this.baseUrl}/repositories/${repoId}/index`, {
      ref,
    });
  }

  listRepositoryRevisions(
    repoId: string,
  ): Observable<RepositoryRevisionRecord[]> {
    return this.http.get<RepositoryRevisionRecord[]>(
      `${this.baseUrl}/repositories/${repoId}/revisions`,
    );
  }

  listPullRequests(
    repoId: string,
  ): Observable<PullRequestWithLatestRevision[]> {
    return this.http.get<PullRequestWithLatestRevision[]>(
      `${this.baseUrl}/pull-requests/repository/${repoId}`,
    );
  }

  ingestPullRequest(payload: {
    repositoryId: string;
    externalPrNumber: number;
    title: string;
    description?: string;
    author: string;
    sourceBranch: string;
    targetBranch: string;
    baseRef: string;
    headRef: string;
  }): Observable<unknown> {
    return this.http.post(`${this.baseUrl}/pull-requests/ingest`, payload);
  }

  listReviewsForRepository(
    repoId: string,
  ): Observable<PersistedPrReviewRecord[]> {
    return this.http.get<PersistedPrReviewRecord[]>(
      `${this.baseUrl}/reviews/repositories/${repoId}`,
    );
  }

  enqueueReview(
    prRevisionId: string,
    options?: { forceRecompute?: boolean },
  ): Observable<ReviewJobRecord> {
    return this.http.post<ReviewJobRecord>(
      `${this.baseUrl}/reviews/enqueue/${prRevisionId}`,
      options ?? {},
    );
  }

  getReviewJob(jobId: string): Observable<ReviewJobRecord> {
    return this.http.get<ReviewJobRecord>(
      `${this.baseUrl}/reviews/jobs/${jobId}`,
    );
  }

  watchReviewJob(jobId: string, intervalMs = 1500): Observable<ReviewJobRecord> {
    return timer(0, intervalMs).pipe(
      switchMap(() => this.getReviewJob(jobId)),
      takeWhile(
        (job) => job.status === 'queued' || job.status === 'running',
        true,
      ),
    );
  }

  executeReview(prRevisionId: string): Observable<PersistedPrReviewRecord> {
    return this.http.post<PersistedPrReviewRecord>(
      `${this.baseUrl}/reviews/execute/${prRevisionId}`,
      {},
    );
  }

  getReview(prRevisionId: string): Observable<PersistedPrReviewRecord> {
    return this.http.get<PersistedPrReviewRecord>(
      `${this.baseUrl}/reviews/pr-revisions/${prRevisionId}`,
    );
  }

  listFeedback(prRevisionId: string): Observable<ReviewFeedbackRecord[]> {
    return this.http.get<ReviewFeedbackRecord[]>(
      `${this.baseUrl}/reviews/pr-revisions/${prRevisionId}/feedback`,
    );
  }

  submitFeedback(
    prRevisionId: string,
    payload: {
      findingId: string;
      action: FeedbackAction;
      comment?: string;
      reviewer?: string;
    },
  ): Observable<ReviewFeedbackRecord> {
    return this.http.post<ReviewFeedbackRecord>(
      `${this.baseUrl}/reviews/pr-revisions/${prRevisionId}/feedback`,
      payload,
    );
  }
}
