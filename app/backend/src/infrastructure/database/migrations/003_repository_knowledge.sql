-- Phase 3: Repository Knowledge and Search
ALTER TABLE repository_revisions
  ADD COLUMN IF NOT EXISTS indexed_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS repository_symbols (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  revision_id UUID NOT NULL REFERENCES repository_revisions(id) ON DELETE CASCADE,
  file_id UUID NOT NULL REFERENCES repository_files(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind VARCHAR(32) NOT NULL,
  container_name TEXT,
  start_line INTEGER NOT NULL,
  end_line INTEGER NOT NULL,
  analyzer VARCHAR(32) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_repo_symbols_rev_name
  ON repository_symbols (revision_id, name);

CREATE INDEX IF NOT EXISTS idx_repo_symbols_file
  ON repository_symbols (file_id);

CREATE INDEX IF NOT EXISTS idx_repo_symbols_repo_rev_kind
  ON repository_symbols (repository_id, revision_id, kind);

CREATE TABLE IF NOT EXISTS repository_imports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  revision_id UUID NOT NULL REFERENCES repository_revisions(id) ON DELETE CASCADE,
  source_file_id UUID NOT NULL REFERENCES repository_files(id) ON DELETE CASCADE,
  import_source TEXT NOT NULL,
  specifiers TEXT[] NOT NULL DEFAULT '{}',
  line INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_repo_imports_rev_file
  ON repository_imports (revision_id, source_file_id);

CREATE INDEX IF NOT EXISTS idx_repo_imports_rev_source
  ON repository_imports (revision_id, import_source);

CREATE TABLE IF NOT EXISTS repository_references (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  revision_id UUID NOT NULL REFERENCES repository_revisions(id) ON DELETE CASCADE,
  source_file_id UUID NOT NULL REFERENCES repository_files(id) ON DELETE CASCADE,
  symbol_name TEXT NOT NULL,
  kind VARCHAR(32) NOT NULL,
  line INTEGER NOT NULL,
  target_file_path TEXT,
  target_symbol TEXT
);

CREATE INDEX IF NOT EXISTS idx_repo_references_rev_symbol
  ON repository_references (revision_id, symbol_name);

CREATE INDEX IF NOT EXISTS idx_repo_references_rev_target
  ON repository_references (revision_id, target_symbol);

CREATE INDEX IF NOT EXISTS idx_repo_references_source_file
  ON repository_references (source_file_id);
