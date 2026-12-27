import { CommonModule } from '@angular/common';
import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import {
  DimensionAssessment,
  FeedbackAction,
  FindingClassification,
  FindingSeverity,
  ImpactedItem,
  PersistedPrReviewRecord,
  ReviewFeedbackRecord,
  ReviewFinding,
  ReviewJobRecord,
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
  private readonly destroyRef = inject(DestroyRef);

  prRevisionId = '';
  review: PersistedPrReviewRecord | null = null;
  activeJob: ReviewJobRecord | null = null;
  feedbackByFindingId = new Map<string, ReviewFeedbackRecord>();
  draftCommentByFindingId = new Map<string, string>();

  loading = false;
  rerunning = false;
  reviewMissing = false;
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
    this.reviewMissing = false;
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
        if (err?.status === 404) {
          this.reviewMissing = true;
          return;
        }
        this.errorMessage =
          err?.error?.message ?? 'Failed to load PR review.';
      },
    });
  }

  rerunReview(): void {
    if (!this.prRevisionId) return;
    this.rerunning = true;
    this.errorMessage = null;
    const forceRecompute = !this.reviewMissing && Boolean(this.review);
    this.api
      .enqueueReview(this.prRevisionId, { forceRecompute })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (job) => {
          this.activeJob = job;
          this.api
            .watchReviewJob(job.id)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
              next: (polledJob) => {
                this.activeJob = polledJob;
                if (polledJob.status === 'completed') {
                  this.rerunning = false;
                  this.reviewMissing = false;
                  this.loadReview();
                } else if (polledJob.status === 'failed') {
                  this.rerunning = false;
                  this.errorMessage =
                    polledJob.lastError?.userMessage ??
                    polledJob.lastError?.message ??
                    'Async PR review job failed.';
                }
              },
              error: (err) => {
                this.rerunning = false;
                this.errorMessage =
                  err?.error?.message ?? 'Failed to poll async PR review job.';
              },
            });
        },
        error: (err) => {
          this.rerunning = false;
          this.errorMessage =
            err?.error?.message ?? 'Failed to enqueue PR review job.';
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

  get evaluatedDimensions(): DimensionAssessment[] {
    return (
      this.review?.dimensionAssessments.filter(
        (d) => d.status === 'evaluated',
      ) ?? []
    );
  }

  get partiallyEvaluatedDimensions(): DimensionAssessment[] {
    return (
      this.review?.dimensionAssessments.filter(
        (d) => d.status === 'partially_evaluated',
      ) ?? []
    );
  }

  get notEvaluatedDimensions(): DimensionAssessment[] {
    return (
      this.review?.dimensionAssessments.filter(
        (d) => d.status === 'not_evaluated',
      ) ?? []
    );
  }

  get recommendationRationale(): string {
    const rev = this.review;
    if (!rev) return '';
    const cov = rev.evaluationCoverage ?? rev.changeSummary.evaluationCoverage;
    const cal = rev.evidenceCalibration ?? rev.changeSummary.evidenceCalibration;
    const highConfirmed = rev.findings.filter(
      (f) => f.classification === 'confirmed_finding' && f.severity === 'high',
    ).length;
    const highConcerns = rev.findings.filter(
      (f) => f.classification === 'potential_concern' && f.severity === 'high',
    ).length;
    const criticalConcerns = rev.findings.filter(
      (f) => f.classification === 'potential_concern' && f.severity === 'critical',
    ).length;

    const scoreText =
      rev.score !== null && rev.changeSummary.scoreSummary?.scoreStatus !== 'not_scored'
        ? `${rev.score}/100`
        : 'not scored (insufficient rubric coverage)';
    const parts: string[] = [];
    if (rev.blockerOverrideApplied) {
      parts.push(
        `Changes requested because ${rev.blockers.length} critical confirmed blocker(s) were verified and override the ${scoreText} aggregate assessment.`,
      );
    } else if (highConfirmed > 0) {
      parts.push(
        `Changes requested because ${highConfirmed} confirmed high-severity finding(s) require resolution before merge.`,
      );
    } else if (criticalConcerns > 0 || highConcerns > 0) {
      parts.push(
        `Human review required because ${criticalConcerns} critical and ${highConcerns} high-risk unresolved potential concern(s) need confirmation.`,
      );
    } else if (cov && !cov.sufficientForApproval) {
      parts.push(
        `Approval is withheld (needs_review) because required verification checks did not run (${cov.missingVerificationAreas.join(', ') || 'insufficient coverage'}).`,
      );
    } else if (rev.recommendation === 'needs_review') {
      parts.push(
        `Human review recommended based on ${scoreText} and identified concerns.`,
      );
    } else {
      parts.push(
        `Score is ${scoreText} with sufficient verification coverage and ${rev.findings.filter((f) => f.classification !== 'not_verifiable').length} actionable remark(s).`,
      );
    }

    if (cal && cal.totalAiCandidates > 0) {
      parts.push(
        `Evidence verifier checked ${cal.totalAiCandidates} AI candidate(s): ${cal.verifiedCount} source-verified, ${cal.downgradedCount} downgraded, ${cal.rejectedCount} rejected.`,
      );
    }
    return parts.join(' ');
  }

  get isOverallScored(): boolean {
    const rev = this.review;
    if (!rev || rev.score === null) return false;
    return rev.changeSummary.scoreSummary?.scoreStatus !== 'not_scored';
  }

  get evaluatedWeightPercent(): number {
    const ratio =
      this.review?.changeSummary.scoreSummary?.evaluatedWeightRatio ?? 0;
    return Math.round(ratio * 100);
  }

  get minimumWeightThresholdPercent(): number {
    const threshold =
      this.review?.changeSummary.scoreSummary?.minimumWeightThreshold ?? 0.45;
    return Math.round(threshold * 100);
  }

  formatLabel(value: string): string {
    return value.replace(/_/g, ' ');
  }
}
