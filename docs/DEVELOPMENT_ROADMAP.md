# PR Review Engine — Development Roadmap

> Single source of truth for tracking the full development lifecycle of the PR Review Engine.

## Current Tracking Summary

- **Historical Technical Baseline (`Phase 0`–`Phase 13`):** `Phase 0`–`Phase 11` are `Verified`; `Phase 12 — Performance and Scalability` is `Ready`. This document remains intact as the historical implementation record of foundational technical phases.
- **Product-Alignment Track (`docs/PRODUCT_ALIGNMENT_ROADMAP.md`):** Established following the `2026-12-25` audit (`docs/PRODUCT_REALITY_REVIEW.md`). Historical milestone records stand at `A1`–`A5` `Verified` and `A6` `Testing`.
- **Post-A6 Stabilization Track (`S1`–`S6` in `docs/PRODUCT_ALIGNMENT_ROADMAP.md`):** Initiated after the `2026-12-27` audit (`docs/POST_A6_SYSTEM_PRODUCT_ACCEPTANCE_AUDIT.md`, commit `dd2b38d`). **Completed:** `S1 — Decision Integrity` (`Verified` `2026-12-27`). **Active:** `S2 — Feedback and Context Correctness` (`Partially Verified` `2026-12-27` — automated suite `58/58` verified; live `HRMS PR #1` Pass B awaiting AI provider recovery). `S3`–`S6` `Not Started` prior to `Phase 12` & `Phase 13`.
- **Product Readiness Principle:**
  - Historical phases (`Phase 0`–`13`) track foundational technical implementation.
  - Product-Alignment milestones (`A1`–`A6`) track the remaining intelligence, behavioral reasoning, evidence-verification, and epistemic-honesty gaps.
  - Completing a historical phase does **not** automatically mean the product is ready; product acceptance is determined by demonstrated review intelligence rather than completed infrastructure tasks alone.
- **Last Updated:** `2026-12-27`

---

## Progress Tracking System

### Status Definitions
Use these statuses consistently across phases and tasks:

- **Not Started** — Work has not begun; prerequisite phases or tasks are not yet complete.
- **Ready** — Dependencies are satisfied and work can begin.
- **In Progress** — Actively being designed, coded, or iterated on.
- **Implemented** — Code has been written, but acceptance criteria and verification are not yet complete.
- **Testing** — Tests and runtime output inspection are underway.
- **Verified** — All defined acceptance criteria are satisfied with passing tests and inspected runtime outputs.
- **Blocked** — Progress is halted by an external dependency, unresolved architectural question, or defect.
- **Deferred** — Intentionally postponed until implementation evidence justifies addressing it.

> **Verification Rule:** A phase or task must **not** be marked `Verified` merely because code has been written or compilation succeeds. Verification requires its defined acceptance criteria to be satisfied and runtime outputs inspected.

---

## Mandatory Development Workflow

All development proceeds phase by phase and task by task using:

**`Plan → Implement → Test → Observe → Evaluate → Refine → Verify → Integrate`**

1. **Plan:** Review relevant architecture docs (`AGENTS.md`, `docs/03_ENGINE_DESIGN/*`, `docs/04_DISCOVERY/OPEN_QUESTIONS.md`) and confirm task scope and boundaries.
2. **Implement:** Build the task in the modular `TypeScript` (`Node.js LTS`) backend (or `Angular` frontend in Phase 9) without introducing deferred technologies.
3. **Test:** Write and run independent unit/integration tests for the module.
4. **Observe:** Inspect actual runtime behavior, logs, and generated outputs.
5. **Evaluate:** Identify missing functionality, unnecessary complexity, inefficiencies, or architectural gaps.
6. **Refine:** Improve the implementation based on observed evidence.
7. **Verify:** Confirm all acceptance criteria for the task/phase are met.
8. **Integrate:** Connect the verified module with adjacent modules and verify interface contracts.

### Workflow Rules
- Do **not** start the next major phase automatically without verifying the current phase's deliverables and acceptance criteria.
- A phase may contain multiple implementation iterations.
- When implementation exposes a new requirement or architectural issue, record it under `Newly Identified` in `docs/04_DISCOVERY/OPEN_QUESTIONS.md` and resolve it before expanding scope unnecessarily.

---

## Confirmed Architecture & Technology Baseline

This roadmap builds on the confirmed decisions in `AGENTS.md`, `docs/02_PRODUCT_DEFINITION/PROJECT_OVERVIEW.md`, `docs/02_PRODUCT_DEFINITION/PRODUCT_PRINCIPLES.md`, and `docs/04_DISCOVERY/OPEN_QUESTIONS.md`:

- **Confirmed Stack:** `TypeScript`, `Node.js (LTS)`, `NestJS`, `Angular`, `PostgreSQL` (relational storage and graph-like relationship traversal initially), `Tree-sitter`, `Roslyn` (C# semantic analysis), `Git CLI`, `ripgrep` and indexed search, provider-independent AI adapter, and `Docker`.
- **Modular Architecture:** Modular backend first (logically separating API and background worker responsibilities), on-demand PR review workflow, shared language-agnostic **Repository Intelligence**, PR diff-first **Context Engine** (with 3-layer separation: `PR Context Session`, `Reusable Context Cache`, `Context History`), **Impact Analysis** consuming Repository Intelligence, and **Decision Engine** consuming prepared context bundles.
- **Explicitly Deferred (not rejected):** `Rust`, `Go`, `Python`, `Redis`, dedicated message brokers, graph databases, microservices, and unresolved scoring/storage/batching details.

---

## Phase Overview

| Phase | Name | Dependencies | Status |
|---|---|---|---|
| Phase 0 | Development Foundation | None | Verified |
| Phase 1 | Repository Intelligence Foundation | Phase 0 | Verified |
| Phase 2 | Code Understanding | Phase 0, Phase 1 | Verified |
| Phase 3 | Repository Knowledge and Search | Phase 0, Phase 1, Phase 2 | Verified |
| Phase 4 | Git and PR Integration | Phase 0, Phase 1 | Verified |
| Phase 5 | Context Engine | Phase 0, Phase 1, Phase 2, Phase 3, Phase 4 | Verified |
| Phase 6 | Impact Analysis | Phase 1, Phase 2, Phase 3, Phase 4 | Verified |
| Phase 7 | Decision Engine | Phase 0, Phase 5 | Verified |
| Phase 8 | End-to-End Review Workflow | Phase 1–7 | Verified |
| Phase 9 | Developer Experience | Phase 0, Phase 4, Phase 8 | Verified |
| Phase 10 | Feedback and Learning | Phase 7, Phase 8, Phase 9 | Verified |
| Phase 11 | Security and Reliability | Phase 0–9 | Verified |
| Phase 12 | Performance and Scalability | Phase 3, Phase 5, Phase 8, Phase 11 | Ready |
| Phase 13 | Release and Deployment | Phase 8, Phase 9, Phase 11, Phase 12 | Not Started |

---

## Phase 0 — Development Foundation

### 1. Objective
Establish the modular `TypeScript` / `NestJS` / `Node.js (LTS)` backend foundation, database connectivity, testing harness, and `Docker` development environment so all subsequent modules can be built, tested, and observed consistently.

### 2. Scope
Backend framework confirmation (`NestJS`), repository inspection and modular structure planning, project structure with logical API/worker separation, `PostgreSQL` integration, configuration, structured logging, error handling, test runner setup, and local `Docker` development environment.

### 3. Implementation Tasks
- **Phase 0.1 — Repository Inspection & Structure Planning (Completed):**
  - Confirm `NestJS` as the backend framework (`Confirmed` on `2026-12-15`).
  - Inspect existing repository structure, Git setup, and baseline configuration, and define the modular `NestJS` folder structure and initial dependencies.
- **Phase 0.2 — NestJS Application Initialization (Completed):**
  - Initialize `TypeScript` (`Node.js LTS`) and `NestJS` workspace configuration with strict type-checking and linting.
  - Establish modular backend directory/module boundaries (API entrypoint, background worker entrypoint, shared infrastructure, and placeholders for Repository Intelligence, Context Engine, Impact Analysis, and Decision Engine).
- **Phase 0.3 — PostgreSQL, Configuration, Logging & Testing (Completed):**
  - Integrate `PostgreSQL` connection management and initial migration/schema tooling.
  - Implement typed environment and configuration management.
  - Implement structured logging and baseline error-handling conventions.
  - Configure automated unit and integration testing infrastructure.
- **Phase 0.4 — Docker Setup & Foundation Verification (Completed & Verified):**
  - Create `Docker` development environment configuration (app + `PostgreSQL`) and verify startup, health checks, and baseline tests.

### 4. Dependencies
- None.

### 5. Expected Deliverables
- Running `TypeScript` / `NestJS` (`Node.js LTS`) modular backend skeleton with API and worker entrypoints.
- Working `PostgreSQL` connection and migration mechanism.
- Configured test suite, logger, config loader, and `Docker` dev setup.

### 6. Acceptance Criteria
- Application builds cleanly with `TypeScript` strict checks.
- API and worker processes start in the `Docker` dev environment and connect to `PostgreSQL`.
- Sample unit and integration tests execute and pass.

### 7. Testing and Verification
- Run build, lint, and sample test suite; inspect startup logs and `PostgreSQL` health-check output.

### 8. Known Open Questions
- Exact durable `PostgreSQL`-backed job-processing mechanism (`docs/04_DISCOVERY/OPEN_QUESTIONS.md`).

### 9. Status
`Verified` (`tsc --noEmit`, `eslint`, `nest build`, `jest` 11/11, `docker compose up -d --build`, live `001_initial_schema.sql` migration, `/health`, `/health/ready`, and `backend-worker` startup all verified)

---

## Phase 1 — Repository Intelligence Foundation

### 1. Objective
Build the foundational repository registration, Git inspection, and file inventory capabilities for the shared **Repository Intelligence** module.

### 2. Scope
Repository registration, `Git CLI` inspection, repository scanning, file inventory, file metadata, content hashing, commit/revision tracking, and initial metadata persistence in `PostgreSQL`.

### 3. Implementation Tasks
- Implement repository identification and registration model and service.
- Build `Git CLI` wrapper for safe read-only repository inspection (branches, commits, file trees).
- Implement repository scanner to walk tracked files while respecting ignore rules.
- Build file inventory and file metadata extraction (path, size, extension, status).
- Implement deterministic content hashing for change detection and freshness checks.
- Implement revision and commit SHA tracking per repository.
- Persist initial repository, revision, and file metadata in `PostgreSQL`.

### 4. Dependencies
- Phase 0.

### 5. Expected Deliverables
- Repository Intelligence foundation module capable of registering a local/cloned Git repository, scanning its files at a specific commit, and storing file/revision metadata.

### 6. Acceptance Criteria
- Given a Git repository and commit SHA, the scanner produces an accurate file inventory with content hashes and persists it to `PostgreSQL`.
- Re-scanning an unchanged commit detects matching hashes without duplicating records.

### 7. Testing and Verification
- Integration tests against real sample Git repositories (multi-branch, multi-commit) verifying file counts, hashes, and `PostgreSQL` records.

### 8. Known Open Questions
- How repository working copies/clones are managed on disk across concurrent reviews.

### 9. Status
`Verified` (`002_repository_intelligence_foundation.sql`, `GitService`, `RepositoryScannerService`, `RepositoryIntelligenceService`, `tsc --noEmit`, `eslint`, `nest build`, and `jest` 13/13 including real Git multi-branch/multi-commit + live PostgreSQL idempotency integration tests all verified)

---

## Phase 2 — Code Understanding

### 1. Objective
Enable language-agnostic syntax parsing via `Tree-sitter` and pluggable language-specific semantic analysis (starting with `Roslyn` for C#) to extract symbols, imports, and references.

### 2. Scope
`Tree-sitter` integration, language detection, syntax parsing, symbol/import/reference extraction, language-specific analyzer interfaces, and initial C# semantic analysis via `Roslyn`.

### 3. Implementation Tasks
- Implement file language detection from paths and content signals.
- Integrate `Tree-sitter` for common syntax-level parsing across supported languages.
- Implement syntax-based symbol extraction (classes, functions, methods, interfaces, types).
- Implement import/module dependency discovery.
- Implement syntax-level reference/call-site discovery.
- Define clean analyzer interfaces for pluggable language-specific semantic analyzers.
- Integrate `Roslyn` as a specialized C# semantic analyzer behind the analyzer interface.

### 4. Dependencies
- Phase 0, Phase 1.

### 5. Expected Deliverables
- Pluggable code-understanding pipeline producing structured symbols, imports, and references for parsed files, with deeper semantic output for C# via `Roslyn`.

### 6. Acceptance Criteria
- `Tree-sitter` parses multi-language sample files and extracts accurate symbol/import/reference structures with file/line positions.
- `Roslyn` analyzer resolves C# semantic symbols and cross-file references beyond syntax-only parsing.

### 7. Testing and Verification
- Unit and integration tests on sample TypeScript, C#, and multi-language fixtures; inspect extracted symbol/reference JSON outputs against source code.

### 8. Known Open Questions
- Which languages beyond TypeScript and C# should be prioritized in early `Tree-sitter` grammar support.
- How deep progressive analysis (data interactions, execution paths) should go in early iterations.

### 9. Status
`Verified` (`detectLanguage`, `TreeSitterAnalyzer` via `web-tree-sitter@0.20.8` + `tree-sitter-wasms`, `RoslynAnalyzer` via `.NET 8` + `Microsoft.CodeAnalysis.CSharp`, `CodeUnderstandingService`, `tsc --noEmit`, `eslint`, `nest build`, and `jest` 17/17 including TypeScript, Python, and cross-file C# semantic tests all verified)

---

## Phase 3 — Repository Knowledge and Search

### 1. Objective
Persist parsed code understanding into an incrementally updated, revision-aware **Repository Intelligence** store supporting fast text search, indexed lookup, and graph-like relationship traversal.

### 2. Scope
Persistent repository knowledge model in `PostgreSQL`, file/symbol indexing, relationship representation, `ripgrep` fast text search, indexed search, relationship queries, graph-like traversal, incremental indexing, and revision-aware freshness.

### 3. Implementation Tasks
- Design and implement the persistent repository knowledge schema in `PostgreSQL` (files, symbols, relationships, revisions).
- Build file and symbol indexing pipelines from Phase 2 outputs.
- Implement relationship representation (imports, callers/callees, inheritance/implementations).
- Integrate `ripgrep` for fast repository text search.
- Implement indexed symbol and metadata search in `PostgreSQL`.
- Implement relationship queries and bounded graph-like traversal over relational tables.
- Implement incremental indexing triggered by revision/content-hash diffs.
- Implement revision-aware freshness validation for stored repository knowledge.

### 4. Dependencies
- Phase 0, Phase 1, Phase 2.

### 5. Expected Deliverables
- Queryable, incrementally updated Repository Intelligence service supporting both `ripgrep` text search and structured relationship traversal.

### 6. Acceptance Criteria
- Incremental re-indexing of a commit with small changes only re-parses modified/affected files.
- Queries return accurate callers, callees, symbol definitions, and `ripgrep` matches tied to the repository revision.

### 7. Testing and Verification
- Integration tests measuring incremental vs. full index behavior and verifying traversal queries on multi-file sample repositories.

### 8. Known Open Questions
- Exact PostgreSQL indexing/representation strategy for graph-like relationship queries (`docs/04_DISCOVERY/OPEN_QUESTIONS.md`).

### 9. Status
`Verified` (`003_repository_knowledge.sql`, `KnowledgeRepository`, `RipgrepSearchService`, `RepositoryKnowledgeService`, `tsc --noEmit`, `eslint`, `nest build`, and `jest` 18/18 including incremental indexing, freshness checks, symbol/caller/callee/traversal queries, and `ripgrep` search integration tests all verified)

---

## Phase 4 — Git and PR Integration

### 1. Objective
Connect the system to Git hosting providers and PR events to ingest PR metadata, extract diffs, and identify changed files and symbols.

### 2. Scope
Provider-agnostic Git provider integration architecture, initial GitHub integration (subject to confirming provider scope), webhook handling, PR metadata ingestion, base/head revision identification, diff extraction, changed-file/changed-symbol identification, and PR lifecycle management.

### 3. Implementation Tasks
- Define provider-agnostic Git provider integration interfaces (PR metadata, diffs, comments/status).
- Implement initial GitHub integration (subject to confirming provider scope).
- Implement webhook intake and validation for PR opened/updated/synchronized events.
- Implement PR metadata ingestion (title, description, author, branches, commit SHAs).
- Implement base and head revision identification and `Git CLI` diff extraction.
- Map diff hunks to changed files and changed symbols using Phase 2/3 outputs.
- Implement PR lifecycle state tracking (new commit invalidating prior commit review state).

### 4. Dependencies
- Phase 0, Phase 1 (and Phase 2/3 for symbol mapping).

### 5. Expected Deliverables
- PR ingestion module capable of receiving PR events, extracting diffs between base and head revisions, and identifying changed files and symbols.

### 6. Acceptance Criteria
- A PR event produces a structured PR change record tied to exact base and head commit SHAs, with accurate changed files, hunks, and affected symbols.
- Pushing a new commit to an open PR triggers a fresh commit-specific review cycle.

### 7. Testing and Verification
- Webhook payload fixture tests and integration tests against real Git branches/diffs.

### 8. Known Open Questions
- Confirmation of initial Git provider scope (GitHub first vs. GitLab/Azure DevOps/Bitbucket).

### 9. Status
`Verified` (`004_pr_integration.sql`, `parseUnifiedDiff`, `GitService.diffRevisions`, `GitHubProviderAdapter`, `PrSymbolMapper`, `PrIntegrationService`, `tsc --noEmit`, `eslint`, `nest build`, and `jest` 21/21 including webhook HMAC verification, diff/symbol mapping, and revision-superseding lifecycle integration tests all verified)

---

## Phase 5 — Context Engine

### 1. Objective
Implement the **Context Engine** to discover, select, assemble, cache, and deliver commit-specific, bounded context bundles to the Decision Engine.

### 2. Scope
PR diff-first discovery, context source discovery, relevant-file retrieval, Repository Intelligence queries, context selection/prioritization/assembly, context tracking, token/resource management, context handoff/rollover, large PR batching, `Reusable Context Cache`, freshness/invalidation, `PR Context Session` management, and failure recovery.

### 3. Implementation Tasks
- Implement commit-specific `PR Context Session` lifecycle (`Hybrid Ephemeral-First` model).
- Implement PR diff-first discovery workflow starting from changed files and symbols.
- Implement Repository Intelligence queries for callers, callees, related implementations, and tests.
- Implement `Reusable Context Cache` with revision and content-hash freshness validation.
- Implement context selection, relevance prioritization, and deduplication.
- Implement structured context bundle assembly with provenance metadata (source, path/lines, explicit vs. inferred, retrieval reason).
- Implement token/size budget tracking and resource management.
- Implement batch-based context processing for large PRs (grouping related files, saving intermediate results).
- Implement context handoff / rollover preserving original evidence and intermediate results.
- Implement failure recovery checkpoints and configurable retry handling for retryable vs. permanent failures.
- Implement scheduled cleanup for expired temporary `PR Context Session` data (7-day proposed default, configurable) without deleting cache or `Context History`.

### 4. Dependencies
- Phase 0, Phase 1, Phase 2, Phase 3, Phase 4.

### 5. Expected Deliverables
- Context Engine module producing a structured, provenance-tagged context bundle for a PR commit, with caching, batching, rollover, and session cleanup.

### 6. Acceptance Criteria
- Given a PR diff, the engine assembles relevant surrounding code and tests without loading the entire repository.
- A new commit on the same PR creates a new session and never silently reuses stale PR-specific context.
- Large multi-file PRs are processed in bounded batches with intermediate checkpoints and recoverable failures.

### 7. Testing and Verification
- Unit and integration tests covering diff-first retrieval, cache hit/invalidation on file edits, large-PR batching/rollover simulation, retry/recovery, and session expiration cleanup.

### 8. Known Open Questions
- MVP context source set, dynamic batch sizing, file grouping rules, rollover preservation details, cache invalidation keys, checkpoint storage, failure classification, and per-layer retention (`docs/04_DISCOVERY/OPEN_QUESTIONS.md`).

### 9. Status
`Verified` (`005_context_engine.sql`, 3-layer `ContextEngineRepository`, `ContextBatchingService`, `context-budget`, `ContextEngineService`, `ContextEngineController`, `tsc --noEmit`, `eslint`, `nest build`, and `jest` 24/24 including 420-file batching/rollover, diff-first retrieval, commit-specific session isolation, cache validation, retry limits, and independent session cleanup tests all verified)

---

## Phase 6 — Impact Analysis

### 1. Objective
Implement **Impact Analysis** as a consumer of **Repository Intelligence** to identify, rank, and explain potentially affected code, tests, and components.

### 2. Scope
Changed-file/symbol analysis, relationship-based candidate discovery, affected code identification, impact ranking, dependency/reference analysis, test/component discovery, and evidence-backed impact explanations.

### 3. Implementation Tasks
- Implement changed-file and changed-symbol impact entrypoints consuming Repository Intelligence.
- Implement relationship-based candidate discovery (direct/transitive callers, dependents, interface implementations).
- Implement potentially affected code identification and bounded traversal.
- Implement impact ranking based on relationship distance, symbol usage, and change scope.
- Implement dependency and reference analysis across modules/components.
- Implement related test and component discovery where source relationships exist.
- Generate evidence-backed impact explanations citing exact files, lines, and relationships.

### 4. Dependencies
- Phase 1, Phase 2, Phase 3, Phase 4.

### 5. Expected Deliverables
- Impact Analysis module producing ranked, evidence-backed impact reports for PR changes without owning a separate repository model.

### 6. Acceptance Criteria
- For a modified method/type, Impact Analysis identifies direct callers, affected tests, and downstream components with traceable source references.
- Impact Analysis queries Repository Intelligence directly and maintains no duplicate codebase index.

### 7. Testing and Verification
- Integration tests on multi-module sample repositories verifying recall of affected callers/tests and accuracy of cited evidence.

### 8. Known Open Questions
- Impact ranking weights and traversal depth limits (`docs/04_DISCOVERY/OPEN_QUESTIONS.md`).

### 9. Status
`Verified` (`findReverseDependents` in Repository Intelligence, `impact-ranker`, `ImpactAnalysisService`, `ImpactAnalysisController`, `tsc --noEmit`, `eslint`, `nest build`, and `jest` 27/27 including multi-module caller, transitive dependent, test, and component discovery tests all verified)

---

## Phase 7 — Decision Engine

### 1. Objective
Implement the **Decision Engine** to evaluate prepared context bundles using deterministic checks and reasoned AI analysis (via the provider-independent adapter), producing evidence-backed findings, scores, and recommendations.

### 2. Scope
PR change understanding, structured change summaries, code evaluation (correctness, performance, security, compatibility, test coverage, maintainability), deterministic + AI evidence validation, finding generation, severity/confidence, PR scoring, recommendations, and critical finding override.

### 3. Implementation Tasks
- Implement provider-independent AI adapter interface and initial adapter implementation.
- Implement PR change understanding and structured change summary generation.
- Integrate deterministic checks (build/compile, test execution, static analysis outputs where available).
- Implement evaluation pipelines across dimensions: correctness, logic/behavior, performance, security, compatibility, test coverage, and maintainability.
- Implement evidence validation separating confirmed facts, potential concerns, and unverifiable behavior (`Missing context ≠ defect`).
- Implement structured finding generation with file/line citations, severity, and confidence.
- Implement PR scoring and recommendation generation (keeping formula/weights configurable/open for refinement).
- Implement critical finding override so high aggregate scores never hide blockers.

### 4. Dependencies
- Phase 0, Phase 5 (and Phase 6 impact data within the prepared context/evaluation inputs).

### 5. Expected Deliverables
- Decision Engine module consuming a context bundle and returning a structured, explainable PR assessment, findings list, score, and recommendation.

### 6. Acceptance Criteria
- Findings cite supporting files/lines/checks and distinguish `Confirmed finding`, `Potential concern`, and `Not verifiable / insufficient context`.
- Missing business requirements are reported as unverifiable rather than penalized as defects.
- A critical blocker surfaces as a blocker regardless of aggregate score.

### 7. Testing and Verification
- Deterministic evaluation tests, mocked/live AI adapter tests, and golden-PR evaluation inspections verifying evidence traceability and blocker override behavior.

### 8. Known Open Questions
- Final evaluation categories, score meaning, deterministic vs. AI boundary, severity/confidence rules, deduplication, blocker thresholds, and AI finding validation (`docs/04_DISCOVERY/OPEN_QUESTIONS.md`).

### 9. Status
`Verified` (`AiModule` provider-independent adapter, `deterministic-evaluator`, hybrid `scoring-model` with critical blocker override, `DecisionEngineService`, `DecisionEngineController`, `tsc --noEmit`, `eslint`, `nest build`, and `jest` 32/32 including missing-context non-penalty, blocker override, static diff patterns, AI finding validation, and live end-to-end PR evaluation tests all verified)

---

## Phase 8 — End-to-End Review Workflow

### 1. Objective
Orchestrate **Repository Intelligence**, **Context Engine**, **Impact Analysis**, and **Decision Engine** into a reliable, durable on-demand PR review workflow.

### 2. Scope
Connecting all four engines, complete PR review orchestration, durable job execution, partial failure handling, retries, review result persistence, and end-to-end execution validation.

### 3. Implementation Tasks
- Connect Repository Intelligence incremental updates to PR review triggers.
- Connect Context Engine and Impact Analysis to assemble the complete review context bundle.
- Connect Decision Engine to evaluate the bundle and produce findings/recommendations.
- Implement end-to-end orchestration workflow using the durable job-processing mechanism.
- Implement partial failure handling (e.g., degraded context tiers or unavailable optional sources).
- Implement end-to-end retry handling and graceful failure reporting.
- Persist complete review runs, findings, scores, limitations, and `Context History` in `PostgreSQL`.
- Validate complete PR review execution from webhook/trigger to persisted result (and optional PR comment/status output).

### 4. Dependencies
- Phase 1, Phase 2, Phase 3, Phase 4, Phase 5, Phase 6, Phase 7.

### 5. Expected Deliverables
- Working end-to-end PR review pipeline executing on-demand reviews and persisting explainable results.

### 6. Acceptance Criteria
- Triggering a review on a sample PR executes all four modules in sequence/coordination and produces a persisted, explainable review output.
- Simulated transient failures retry cleanly; permanent failures record diagnostics and surface a graceful failure state.

### 7. Testing and Verification
- End-to-end integration tests on real/fixture PRs covering rich, limited, minimal, and failure scenarios; inspect persisted review records and logs.

### 8. Known Open Questions
- Durable `PostgreSQL`-backed job-processing implementation details and PR status/comment publishing rules.

### 9. Status
`Verified` (`006_review_workflow.sql`, durable `PostgreSQL` `FOR UPDATE SKIP LOCKED` `JobsModule`, `ReviewWorkflowRepository`, `ReviewOrchestratorService`, `ReviewWorkerRunner`, `ReviewWorkflowController`, `tsc --noEmit`, `eslint`, `nest build`, `jest` 33/33 across 17 suites including E2E workflow, partial-failure, and transient retry recovery tests, plus live Docker Compose API/Worker rebuild & health check all verified)

---

## Phase 9 — Developer Experience

### 1. Objective
Build the `Angular` web application so reviewers and teams can inspect repositories, PR reviews, change summaries, evidence-backed findings, impact visualizations, and recommendations.

### 2. Scope
`Angular` application foundation, repository dashboard, PR review dashboard, change summaries, findings/evidence views, impact visualization, score/recommendation display, and developer interaction/feedback UI.

### 3. Implementation Tasks
- Initialize `Angular` workspace and API client integration with the TypeScript backend.
- Build repository dashboard (registered repositories, indexing status, recent PRs).
- Build PR review dashboard (review status, commit association, context quality/limitations).
- Build structured change summary view.
- Build findings and evidence presentation (filtering by severity/confidence/classification, code/line citations).
- Build impact visualization showing affected files, symbols, and tests.
- Build score and recommendation presentation (highlighting critical blockers and unverifiable areas).
- Build developer interaction controls (accept/reject finding, add feedback/corrections).

### 4. Dependencies
- Phase 0, Phase 4, Phase 8.

### 5. Expected Deliverables
- `Angular` frontend application connected to the backend API displaying end-to-end PR review results.

### 6. Acceptance Criteria
- Reviewers can browse repositories, open a PR review, inspect findings with cited evidence, view impact relationships, and submit feedback on findings.

### 7. Testing and Verification
- Frontend component/unit tests and end-to-end UI tests against backend APIs; inspect rendered review outputs.

### 8. Known Open Questions
- UI/UX layout details, authentication flow in UI, and PR provider deep-linking.

### 9. Status
`Verified` (`app/frontend` Angular 19 app, `RepositoryDashboardComponent`, `PrReviewDashboardComponent`, `PrReviewApiService`, `007_review_feedback.sql`, backend list/feedback/CORS additions, `ng build`, Karma/Jasmine 3/3 tests, live Docker Compose `frontend` + `backend-api` + `backend-worker` + `postgres`, `http://localhost:4200` + `/api/health/ready` Nginx proxy, and `jest` 17/17 suites / 33/33 tests against live PostgreSQL all verified)

---

## Phase 10 — Feedback and Learning

### 1. Objective
Capture developer feedback on review findings and analyze historical review decisions to improve review quality over time through controlled mechanisms.

### 2. Scope
Capturing accepted/rejected findings and developer corrections, storing review feedback, analyzing historical decisions, improving decision quality, and introducing controlled learning mechanisms (without assuming automatic model training).

### 3. Implementation Tasks
- Implement backend APIs and storage for capturing accepted findings, rejected findings, and developer corrections.
- Persist structured review feedback linked to `Context History`, findings, and commit context.
- Build analysis utilities to inspect historical review decisions, false-positive patterns, and noisy rules.
- Implement controlled quality-improvement mechanisms (e.g., prompt/rule/ranking calibration or historical precedent retrieval) based on observed feedback.
- Evaluate whether any further learning or model-tuning mechanism is justified by collected evidence.

### 4. Dependencies
- Phase 7, Phase 8, Phase 9.

### 5. Expected Deliverables
- Feedback persistence pipeline and historical decision analysis tools informing controlled Decision Engine and Context Engine refinements.

### 6. Acceptance Criteria
- Developer accept/reject/correction actions persist accurately and can be queried per repository, rule/dimension, and finding type.
- Feedback analysis produces actionable reports on false positives and missed issues.

### 7. Testing and Verification
- Integration tests for feedback capture/retrieval and verification of controlled calibration outputs on historical PR fixtures.

### 8. Known Open Questions
- Which controlled learning/calibration mechanisms provide measurable value without risking unverified rule drift.

### 9. Status
`Verified` (`008_feedback_learning.sql`, `FeedbackLearningRepository`, `FeedbackLearningService`, `FeedbackLearningController`, controlled calibration integration in `DecisionEngineService`, `ReviewOrchestratorService.submitFeedback` delegation, `tsc --noEmit`, `eslint`, `nest build`, `jest` 19/19 suites / 36/36 tests against live PostgreSQL, and Docker rebuild/health check all verified)

---

## Phase 11 — Security and Reliability

### 1. Objective
Implement comprehensive security, access control, secrets protection, tenant isolation, and operational reliability across the platform.

### 2. Scope
Repository access permissions, secure credential handling, isolated repository processing, safe Git operations, secrets protection, input validation, tenant isolation (where applicable), job recovery, failure handling, auditability, and source-code privacy.

### 3. Implementation Tasks
- Implement repository access control and authorization checks aligned with user/provider permissions.
- Implement secure credential and token storage/rotation handling.
- Harden Git operations and repository processing isolation (sandboxing, path/command sanitization).
- Implement secrets detection and redaction before context assembly or external AI adapter calls.
- Enforce strict input validation across APIs, webhooks, and worker payloads.
- Implement tenant/organization isolation boundaries in `PostgreSQL` and temporary session/cache storage.
- Harden job recovery, idempotency, and failure isolation.
- Implement security audit logging (access, context retrieval, external AI egress) without leaking sensitive payloads.
- Enforce source-code privacy and data-retention/deletion policies.

### 4. Dependencies
- Phase 0–9.

### 5. Expected Deliverables
- Hardened platform enforcing authorization, secret redaction, safe Git execution, tenant isolation, and auditability.

### 6. Acceptance Criteria
- Unauthorized users/tenants cannot access restricted repositories, context, or reviews.
- Detected secrets are redacted prior to external AI calls; malicious webhook/Git inputs are rejected safely.
- Audit logs record key access and review events.

### 7. Testing and Verification
- Security and authorization integration tests, secret-redaction tests, path-traversal/command-injection negative tests, and failure-recovery drills.

### 8. Known Open Questions
- All items under `Security and compliance` in `docs/04_DISCOVERY/OPEN_QUESTIONS.md` (external model data-egress policies, compliance standards, retention/deletion SLAs).

### 9. Status
`Verified` (`009_security_reliability.sql`, `SecurityModule`, `SecurityAuthGuard`, `SecurityService` hashed token rotation/revocation & tenant/repo isolation, `SecurityAuditService`, `redactSecrets` on cache/snippets/AI egress, `path-sanitizer` on Git refs/paths/roots, `JobsRepository.requeueStaleJobs`, `git` in Docker runner, `tsc --noEmit`, `eslint`, `nest build`, `jest` 21/21 suites / 40/40 tests against live PostgreSQL, and Docker rebuild/health check all verified)

---

## Phase 12 — Performance and Scalability

### 1. Objective
Optimize and harden the system for large repositories, large PRs (including 400+ file PRs), concurrent reviews, and bounded resource usage.

### 2. Scope
Large repository processing, large PR processing, bounded batching, memory management, concurrent review execution, indexing performance, `PostgreSQL` optimization, context efficiency, processing measurements, and resource limits/backpressure.

### 3. Implementation Tasks
- Benchmark and optimize Repository Intelligence indexing on large repositories.
- Optimize `PostgreSQL` queries, indexes, and relationship traversal performance.
- Tune bounded batching and context rollover for 400+ file PRs.
- Implement memory limits, streaming/chunked parsing, and worker resource guards.
- Implement concurrency controls, rate limiting, and backpressure for simultaneous PR reviews.
- Measure and optimize token usage and context efficiency.
- Add processing telemetry and latency/throughput benchmarks.
- Evaluate whether any measured bottleneck justifies deferred technologies (`Rust`, `Redis`, dedicated queue, etc.).

### 4. Dependencies
- Phase 3, Phase 5, Phase 8, Phase 11.

### 5. Expected Deliverables
- Benchmarked, resource-bounded review pipeline capable of handling large repositories, 400+ file PRs, and concurrent workloads.

### 6. Acceptance Criteria
- Large repository indexing and 400+ file PR reviews complete within defined memory and time budgets without crashing workers.
- Backpressure prevents resource exhaustion under concurrent PR load.

### 7. Testing and Verification
- Load tests, large-repo benchmarks, and 400+ file PR stress tests with inspected memory, CPU, query-plan, and latency metrics.

### 8. Known Open Questions
- Concrete latency/throughput targets and whether measured bottlenecks justify introducing `Rust`, `Redis`, or dedicated queues.

### 9. Status
`Ready`

---

## Phase 13 — Release and Deployment

### 1. Objective
Prepare the complete system for production operation with automated deployment, migrations, observability, backup/recovery, and release validation.

### 2. Scope
Production configuration, `Docker` deployment, database migrations, monitoring, operational logging, deployment automation, backup/recovery, versioning, release validation, and initial production readiness.

### 3. Implementation Tasks
- Finalize production configuration profiles and secrets injection.
- Finalize production `Docker` images and container orchestration configuration.
- Automate safe `PostgreSQL` schema migrations and rollback procedures.
- Set up operational monitoring, health checks, metrics, and alerting.
- Standardize production operational logging and error tracking.
- Implement CI/CD build, test, and deployment automation.
- Implement and test `PostgreSQL` backup and recovery procedures.
- Establish semantic versioning and release changelog process.
- Execute full pre-release validation checklist and initial production readiness sign-off.

### 4. Dependencies
- Phase 8, Phase 9, Phase 11, Phase 12.

### 5. Expected Deliverables
- Production-ready `Docker` deployment artifacts, automated migration/release pipeline, monitoring/alerting setup, and verified backup/recovery runbooks.

### 6. Acceptance Criteria
- Clean deployment from scratch succeeds with automated migrations, passing smoke tests, active monitoring, and verified backup/restore.

### 7. Testing and Verification
- Staging deployment rehearsal, migration forward/rollback test, backup/restore drill, and production smoke-test verification.

### 8. Known Open Questions
- Target hosting environment and operational SLAs.

### 9. Status
`Not Started`

---

## How to Update This Roadmap

1. Update **Current Tracking Summary** (`Overall Current Phase`, `Current Active Task`, `Last Updated`) whenever active work changes.
2. Update task and phase statuses only with supporting code, test, or verification evidence.
3. Keep `docs/01_PROJECT_GOVERNANCE/PROGRESS.md` synchronized with the current phase, active task, and dated progress log.
4. Record any newly discovered architectural questions in `docs/04_DISCOVERY/OPEN_QUESTIONS.md` under `Newly Identified`.
