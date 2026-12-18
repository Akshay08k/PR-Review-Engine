-- Phase 4: Git and PR Integration
CREATE TABLE IF NOT EXISTS pull_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  provider VARCHAR(32) NOT NULL,
  external_pr_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  author TEXT NOT NULL,
  source_branch TEXT NOT NULL,
  target_branch TEXT NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'open',
  latest_head_sha VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (repository_id, provider, external_pr_number)
);

CREATE INDEX IF NOT EXISTS idx_pull_requests_repo
  ON pull_requests (repository_id, status);

CREATE TABLE IF NOT EXISTS pr_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pull_request_id UUID NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
  base_commit_sha VARCHAR(64) NOT NULL,
  head_commit_sha VARCHAR(64) NOT NULL,
  lifecycle_state VARCHAR(32) NOT NULL DEFAULT 'active',
  changed_file_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (pull_request_id, base_commit_sha, head_commit_sha)
);

CREATE INDEX IF NOT EXISTS idx_pr_revisions_pr_state
  ON pr_revisions (pull_request_id, lifecycle_state);

CREATE TABLE IF NOT EXISTS pr_changed_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pr_revision_id UUID NOT NULL REFERENCES pr_revisions(id) ON DELETE CASCADE,
  file_path TEXT NOT NULL,
  previous_path TEXT,
  change_type VARCHAR(32) NOT NULL,
  additions INTEGER NOT NULL DEFAULT 0,
  deletions INTEGER NOT NULL DEFAULT 0,
  hunks JSONB NOT NULL DEFAULT '[]'::jsonb,
  changed_symbols JSONB NOT NULL DEFAULT '[]'::jsonb,
  UNIQUE (pr_revision_id, file_path)
);

CREATE INDEX IF NOT EXISTS idx_pr_changed_files_rev
  ON pr_changed_files (pr_revision_id);
