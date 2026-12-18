-- Phase 5: Context Engine (Three Independently Managed Layers)

-- Layer 1: Commit-specific temporary PR Context Sessions
CREATE TABLE IF NOT EXISTS pr_context_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pr_revision_id UUID NOT NULL REFERENCES pr_revisions(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  head_commit_sha VARCHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'pending',
  context_quality VARCHAR(32) NOT NULL DEFAULT 'limited',
  token_budget INTEGER NOT NULL,
  tokens_used INTEGER NOT NULL DEFAULT 0,
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3,
  last_error JSONB,
  intermediate_checkpoints JSONB NOT NULL DEFAULT '[]'::jsonb,
  context_bundle JSONB,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (pr_revision_id, head_commit_sha)
);

CREATE INDEX IF NOT EXISTS idx_pr_context_sessions_expires
  ON pr_context_sessions (expires_at);

-- Layer 2: Reusable Context Cache (independent lifecycle; validated by content_hash)
CREATE TABLE IF NOT EXISTS reusable_context_cache (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  file_path TEXT NOT NULL,
  content_hash VARCHAR(64) NOT NULL,
  revision_sha VARCHAR(64) NOT NULL,
  cache_kind VARCHAR(64) NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_accessed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (repository_id, file_path, content_hash, cache_kind)
);

CREATE INDEX IF NOT EXISTS idx_reusable_cache_lookup
  ON reusable_context_cache (repository_id, file_path, content_hash);

-- Layer 3: Context History (persisted separately; never deleted by session cleanup)
CREATE TABLE IF NOT EXISTS context_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  pull_request_id UUID REFERENCES pull_requests(id) ON DELETE SET NULL,
  commit_sha VARCHAR(64) NOT NULL,
  summary TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_context_history_repo
  ON context_history (repository_id, created_at DESC);
