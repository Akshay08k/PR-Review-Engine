-- Phase 9/10 bridge: Persist developer review feedback on findings
CREATE TABLE IF NOT EXISTS review_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pr_revision_id UUID NOT NULL REFERENCES pr_revisions(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  finding_id TEXT NOT NULL,
  action VARCHAR(32) NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  reviewer TEXT NOT NULL DEFAULT 'reviewer',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (pr_revision_id, finding_id)
);

CREATE INDEX IF NOT EXISTS idx_review_feedback_revision
  ON review_feedback (pr_revision_id);
