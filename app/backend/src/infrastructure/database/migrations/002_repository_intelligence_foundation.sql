-- Phase 1: Repository Intelligence Foundation
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS repositories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  root_path TEXT NOT NULL UNIQUE,
  default_branch TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS repository_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  commit_sha VARCHAR(64) NOT NULL,
  branch_name TEXT,
  commit_message TEXT,
  committed_at TIMESTAMPTZ,
  scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  file_count INTEGER NOT NULL DEFAULT 0,
  UNIQUE (repository_id, commit_sha)
);

CREATE INDEX IF NOT EXISTS idx_repo_revisions_repo_commit
  ON repository_revisions (repository_id, commit_sha);

CREATE TABLE IF NOT EXISTS repository_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  revision_id UUID NOT NULL REFERENCES repository_revisions(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  file_path TEXT NOT NULL,
  extension TEXT NOT NULL DEFAULT '',
  size_bytes BIGINT NOT NULL,
  content_hash VARCHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'tracked',
  UNIQUE (revision_id, file_path)
);

CREATE INDEX IF NOT EXISTS idx_repo_files_revision
  ON repository_files (revision_id);

CREATE INDEX IF NOT EXISTS idx_repo_files_repo_hash
  ON repository_files (repository_id, content_hash);
