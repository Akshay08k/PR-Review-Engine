-- S1 Score Semantics Correction: allow nullable overall score when rubric coverage is insufficient
ALTER TABLE pr_reviews
  ALTER COLUMN score DROP NOT NULL;
