import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import {
  FeedbackAction,
  FindingClassification,
  FindingSeverity,
  ImpactedItem,
  PersistedPrReviewRecord,
  ReviewFeedbackRecord,
  ReviewFinding,
} from '../../core/api.models';
import { PrReviewApiService } from '../../core/pr-review-api.service';

@Component({
  selector: 'app-pr-review-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './pr-review-dashboard.component.html',
  styleUrl: './pr-review-dashboard.component.scss',
})
export class PrReviewDashboardComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(PrReviewApiService);

  prRevisionId = '';
  review: PersistedPrReviewRecord | null = null;
  feedbackByFindingId = new Map<string, ReviewFeedbackRecord>();
  draftCommentByFindingId = new Map<string, string>();

  loading = false;
  rerunning = false;
  savingFindingId: string | null = null;
  errorMessage: string | null = null;

  classificationFilter: 'all' | FindingClassification = 'all';
  severityFilter: 'all' | FindingSeverity = 'all';
  originFilter: 'all' | 'deterministic' | 'ai_reasoned' = 'all';

  ngOnInit(): void {
    this.prRevisionId =
      this.route.snapshot.paramMap.get('prRevisionId') ?? '';
    if (this.prRevisionId) {
      this.loadReview();
    }
  }

  loadReview(): void {
    this.loading = true;
    this.errorMessage = null;
    forkJoin({
      review: this.api.getReview(this.prRevisionId),
      feedback: this.api.listFeedback(this.prRevisionId),
    }).subscribe({
      next: ({ review, feedback }) => {
        this.review = review;
        this.feedbackByFindingId = new Map(
          feedback.map((f) => [f.findingId, f]),
        );
        for (const item of feedback) {
          this.draftCommentByFindingId.set(item.findingId, item.comment);
        }
        this.loading = false;
      },
      error: (err) => {
        this.loading = false;
        this.errorMessage =
          err?.error?.message ?? 'Failed to load PR review.';
      },
    });
  }

  rerunReview(): void {
    if (!this.prRevisionId) return;
    this.rerunning = true;
    this.errorMessage = null;
    this.api.executeReview(this.prRevisionId).subscribe({
      next: (review) => {
        this.review = review;
        this.rerunning = false;
      },
      error: (err) => {
        this.rerunning = false;
        this.errorMessage =
          err?.error?.message ?? 'Failed to re-run PR review.';
      },
    });
  }

  submitFeedback(finding: ReviewFinding, action: FeedbackAction): void {
    this.savingFindingId = finding.id;
    const comment = this.draftCommentByFindingId.get(finding.id) ?? '';
    this.api
      .submitFeedback(this.prRevisionId, {
        findingId: finding.id,
        action,
        comment,
      })
      .subscribe({
        next: (saved) => {
          this.feedbackByFindingId.set(finding.id, saved);
          this.savingFindingId = null;
        },
        error: (err) => {
          this.savingFindingId = null;
          this.errorMessage =
            err?.error?.message ?? 'Failed to save finding feedback.';
        },
      });
  }

  setDraftComment(findingId: string, value: string): void {
    this.draftCommentByFindingId.set(findingId, value);
  }

  get filteredFindings(): ReviewFinding[] {
    if (!this.review) return [];
    return this.review.findings.filter((f) => {
      if (
        this.classificationFilter !== 'all' &&
        f.classification !== this.classificationFilter
      ) {
        return false;
      }
      if (this.severityFilter !== 'all' && f.severity !== this.severityFilter) {
        return false;
      }
      if (this.originFilter !== 'all' && f.origin !== this.originFilter) {
        return false;
      }
      return true;
    });
  }

  get directImpactedItems(): ImpactedItem[] {
    return (
      this.review?.impactReport?.impactedItems.filter((i) => i.distance <= 1) ??
      []
    );
  }

  get transitiveImpactedItems(): ImpactedItem[] {
    return (
      this.review?.impactReport?.impactedItems.filter((i) => i.distance > 1) ??
      []
    );
  }

  formatLabel(value: string): string {
    return value.replace(/_/g, ' ');
  }
}
