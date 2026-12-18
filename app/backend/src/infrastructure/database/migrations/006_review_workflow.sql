-- Phase 8: End-to-End Review Workflow & Durable PostgreSQL Job Queue

CREATE TABLE IF NOT EXISTS review_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pr_revision_id UUID NOT NULL REFERENCES pr_revisions(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  head_commit_sha VARCHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'queued',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_at TIMESTAMPTZ,
  locked_by TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_error JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_review_jobs_queue
  ON review_jobs (status, available_at, created_at);

CREATE INDEX IF NOT EXISTS idx_review_jobs_revision
  ON review_jobs (pr_revision_id, created_at DESC);

CREATE TABLE IF NOT EXISTS pr_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  review_job_id UUID REFERENCES review_jobs(id) ON DELETE SET NULL,
  pr_revision_id UUID NOT NULL UNIQUE REFERENCES pr_revisions(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  head_commit_sha VARCHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL,
  context_session_id UUID,
  context_quality VARCHAR(32) NOT NULL,
  score INTEGER NOT NULL,
  recommendation VARCHAR(32) NOT NULL,
  blocker_override_applied BOOLEAN NOT NULL DEFAULT FALSE,
  change_summary JSONB NOT NULL,
  impact_report JSONB,
  dimension_assessments JSONB NOT NULL,
  findings JSONB NOT NULL,
  blockers JSONB NOT NULL DEFAULT '[]'::jsonb,
  limitations JSONB NOT NULL DEFAULT '[]'::jsonb,
  partial_failures JSONB NOT NULL DEFAULT '[]'::jsonb,
  ai_used BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pr_reviews_repo
  ON pr_reviews (repository_id, created_at DESC);
