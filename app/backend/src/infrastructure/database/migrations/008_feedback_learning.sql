-- Phase 10: Feedback Analytics and Controlled Calibration

ALTER TABLE review_feedback
  ADD COLUMN IF NOT EXISTS rule_key TEXT,
  ADD COLUMN IF NOT EXISTS dimension VARCHAR(64),
  ADD COLUMN IF NOT EXISTS severity VARCHAR(32),
  ADD COLUMN IF NOT EXISTS classification VARCHAR(32);

CREATE INDEX IF NOT EXISTS idx_review_feedback_repo_rule
  ON review_feedback (repository_id, rule_key);

CREATE TABLE IF NOT EXISTS repository_calibration_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  rule_key TEXT NOT NULL,
  action VARCHAR(32) NOT NULL,
  reason TEXT NOT NULL,
  source_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (repository_id, rule_key)
);

CREATE INDEX IF NOT EXISTS idx_repo_calibration_enabled
  ON repository_calibration_rules (repository_id, enabled);
