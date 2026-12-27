# Project Progress

> This file is the implementation-oriented progress tracker and status source of truth. Never mark a module as implemented or verified merely because its architecture has been discussed.

## Current status

**Stage:** Post-A6 Stabilization (`Build → Observe → Evaluate → Refine → Integrate`)  
**Historical Implementation Baseline:** `Phase 0`–`Phase 11` are `Verified` (`docs/DEVELOPMENT_ROADMAP.md`; `Phase 12` is `Ready`). The application provides a working end-to-end persistence, Git diff, syntax-indexing, async worker, AI reasoning, and Angular UI workflow.  
**Post-A6 System & Product Acceptance Audit (`2026-12-27`, commit `dd2b38d`):** Documented in `docs/POST_A6_SYSTEM_PRODUCT_ACCEPTANCE_AUDIT.md`. Confirmed the system has evolved beyond a basic diff scanner (`A2` and `A5` verified; `A1`, `A3`, `A4`, and `A6` partially verified), **but is not yet accepted as a trustworthy standalone PR decision engine** and is not production-ready.  
**Active Track (`docs/PRODUCT_ALIGNMENT_ROADMAP.md`):** `Post-A6 Stabilization Track` (`S1` `Partially Verified` pending final acceptance sign-off under live AI; `S2`–`S3` `Verified`; `S4`–`S6` remaining)  
**Next Active Milestone:** `S4 — Security and Integration Readiness` (`Ready` — implementation `Not Started`)  
**Last updated:** 2026-12-27

---

## Architecture agreed upon (`Confirmed`)

- **Development workflow:** Build → Observe → Evaluate → Refine → Integrate; make additional architectural decisions when implementation exposes a genuine need.
- **Repository Intelligence:** Reusable, source-code-first, incremental foundation shared across consumers (not built exclusively for Impact Analysis); no premature commitment to a particular graph database or overly deep analysis strategy.
- **Context Engine:** PR diff-first retrieval; distinct separation between persistent Repository Intelligence, Reusable Context Cache, temporary PR Context Sessions, and Context History; support for large PRs, bounded processing, checkpoints, rollover, and revision/content freshness validation.
- **Impact Analysis:** Consumes Repository Intelligence rather than owning a separate repository model; refines impact identification, ranking, and retrieval from implementation evidence.
- **Decision Engine:** Consumes prepared context bundles; evaluates changes to produce evidence-backed findings, a score, and a recommendation; unresolved scoring details remain deferred until practical evaluation provides evidence.

---

## Confirmed technology baseline (`2026-12-10`, framework finalized `2026-12-15`)

- **Confirmed stack:** `TypeScript`, `Node.js (LTS)`, `NestJS` (backend framework), `Angular` (frontend), `PostgreSQL` (relational storage and graph-like relationship traversal initially), `Tree-sitter` (syntax parsing), `Roslyn` (C# semantic analysis), `Git CLI`, `ripgrep` and indexed search, provider-independent AI adapter, and `Docker`.
- **Language-agnostic analysis:** The TypeScript/NestJS backend does not limit supported repository languages; Repository Intelligence remains language-agnostic (`Tree-sitter` + specialized analyzers like `Roslyn` for C#).
- **Still open:** Specific LLM provider/model choices behind the adapter, formal scoring weights/thresholds, and enterprise compliance/retention SLAs (`docs/04_DISCOVERY/OPEN_QUESTIONS.md`).
- **Explicitly deferred (not rejected):** `Rust` (for measured performance-sensitive components), `Go`, `Python`, `Redis`, dedicated message broker, graph database, and microservices.
- **Implementation note:** The confirmed TypeScript/NestJS/PostgreSQL/Angular/Docker stack is implemented across the verified Phase 0–11 technical baseline (`app/`), while remaining intelligence alignment work is tracked under `docs/PRODUCT_ALIGNMENT_ROADMAP.md`.

---

## Module implementation tracker

| Module | Status | Notes |
|---|---|---|
| Repository Intelligence | Verified (Phases 1–3) | Phase 1 (registration, Git CLI, scanner), Phase 2 (Tree-sitter, Roslyn C#), and Phase 3 (PostgreSQL knowledge index, ripgrep search, graph-like traversal, incremental indexing, freshness) all verified |
| Context Engine | Verified (Phase 5) | Hybrid Ephemeral-First 3-layer Context Management (`pr_context_sessions`, `reusable_context_cache`, `context_history`), diff-first retrieval, 400+ file batching/rollover, checkpoints, retries, and independent 7-day cleanup verified |
| Impact Analysis | Verified (Phase 6) | Consumes shared Repository Intelligence (`findCallers`, `findReverseDependents`, `listFilesAtRevision`) to identify, rank, and explain affected files, tests, and components with line-level evidence |
| Decision Engine | Verified (Phase 7) | Provider-independent `AiModule`, deterministic checks & diff rules, `Missing context != defect` handling, hybrid scoring with critical blocker override, and AI finding validation verified |

### Implementation pipeline buckets

- **Historical foundational status (Phases 0–11):** Application code (`app/backend/`, `app/frontend/`), migrations (`001`–`009`), and tests (`21/21` Jest suites, Angular Karma/Jasmine `3/3`) are verified as technical baseline.
- **Product-Alignment Track (`A1`–`A6`, `docs/PRODUCT_ALIGNMENT_ROADMAP.md`):**
  - Historical milestone records: `A1`–`A5` (`Verified`), `A6` (`Testing` — interactive Chrome E2E unexecuted).
  - Post-A6 Audit classification (`2026-12-27`, `dd2b38d`): `A2` & `A5` accepted/verified; `A1`, `A3`, `A4`, & `A6` partially verified pending stabilization.
- **Post-A6 Stabilization Track (`S1`–`S6`, `docs/PRODUCT_ALIGNMENT_ROADMAP.md`):**
  - **Partially verified / corrective pass completed:**
    - `S1 — Decision Integrity` (`Partially Verified` `2026-12-27`, including Acceptance Hardening, Score Semantics Correction & Scoring Integrity Corrective Implementation) — separated `aiChangeSummary` vs `aiBehavioralReasoning` coverage, eliminated `100/100` `logic_behavior` and `80/100` untested `test_confidence` inflation, added 8 explicit `testSuiteState`/`testExecutionState` combinations, verified critical blocker precedence (`99`/`86`/`40`) and unresolved `critical`/`high` concern `needs_review` routing, fixed `AI + build` zero-test approval gate, enforced `MINIMUM_SCORE_WEIGHT_THRESHOLD = 0.45` + `executionVerification` so insufficient coverage (`10%` `change_risk` alone) displays explicit `Not scored` (`score: null` via migration `010`) instead of `40/100`, added deterministic `resolveCanonicalAiDimension` boundary normalization & `business_compliance` actionable-concern rationale accuracy (`21/21` Jest `61/61`, Karma `5/5`), and preserved historical integer records (`scoreSummary.scoreStatus`). Remains `Partially Verified` pending live full-AI behavioral rerun (Gemini returned HTTP `503` on `ai_reasoning`) and interactive Chrome inspection.
  - **Completed:**
    - `S2 — Feedback and Context Correctness` (`Verified` `2026-12-27`, including S2 Corrective Implementation) — scoped AI feedback `ruleKey` (`ai:<pass>:<focus>:<category>`), fixed near-line same-file AI false merges (`areSemanticallyOverlapping`) and `resetSessionForRecompute` `retry_count = 0`, shared `MISSING_TEST_PATTERN`, excluded legacy bare `'ai'` from actionable `noisyRules`, wired explicit/automatic freshness checks + Layer 2 cache reuse, and pinned contract discovery strictly to `headCommitSha` via `git grep` (`59/59` Jest tests, live `HRMS PR #1` Pass B `partialFailures: []`).
    - `S3 — Behavioral Reasoning Reliability` (`Verified` `2026-12-27`) — mapped every `riskHypotheses` entry to explicit resolution state (`confirmed`, `rejected_with_evidence`, `uncertain`, `not_evaluated`) with independent `confidence`, `changedSymbols`, `impactedFiles`, verified `evidenceReferences`, `resultingFindingIds`, and `verificationQuestions`, multi-window continuity recaps, Angular UI rendering, and repeated live `HRMS PR #1` comparisons (`job a8450342` & `job 71aca842`).
  - **Next active task:** `S4 — Security and Integration Readiness` (`Ready`; `Not Started`) — default auth (`SECURITY_AUTH_REQUIRED`), Angular auth headers, `ALLOWED_REPO_ROOTS`, `GITHUB_WEBHOOK_SECRET`, CORS restrictions, and tenant isolation.
  - **Planned follow-on stabilization milestones:** `S5` (Reviewer Experience Acceptance), `S6` (Verification Infrastructure — strictly sandboxed execution or signed CI evidence, Docker Roslyn, `400+`-file benchmarks) — `Not Started`.
  - **Deferred infrastructure/scale phases:** `Phase 12 — Performance and Scalability` (`Ready` in `docs/DEVELOPMENT_ROADMAP.md`), `Phase 13 — Release and Deployment` (`Not Started`)
- **Audited baseline limitations (`docs/PRODUCT_REALITY_REVIEW.md`):**
  - Foundational modules work technically, but AI is disabled by default (`AI_PROVIDER=none`), change understanding/suggested fixes are missing, `100/100` defaults inflate unverified dimensions (`HRMS PR #1` scored `91/100 Approve With Comments` with zero tests/AI), AI findings lack line/snippet verification, and dependency proximity is conflated with behavioral impact.
  - Remaining enterprise compliance/SLA and unresolved scoring/storage details remain `Deferred` in `docs/04_DISCOVERY/OPEN_QUESTIONS.md`.

---

## Agreed / discussed principles (`docs/02_PRODUCT_DEFINITION/PRODUCT_PRINCIPLES.md`)

- The PR should be the starting point for context discovery.
- PR descriptions and linked work items are useful but optional.
- The engine should still review PRs with limited or minimal context.
- Missing business requirements should not automatically count as a defect or a failing score.
- The engine should distinguish confirmed findings, potential concerns, and unverifiable behavior.
- Findings should be supported by evidence.
- Deterministic checks should be used where appropriate.
- Critical findings must not be hidden by a high aggregate score.
- The product should provide value beyond a single LLM API call.
- PR-specific context must be tied to an exact commit.
- Reusable context must be validated for identity and freshness before reuse.
- Large workloads must be broken into manageable units and must not depend on a single AI context window.
- Temporary PR sessions, reusable structural cache, and historical context must have independently managed lifecycles.
- Repository Intelligence is a shared, source-code-first foundation.
- Confirmed capabilities are built, observed, evaluated, refined, and integrated iteratively.
- Use a modular `TypeScript` / `NestJS` (`Node.js LTS`) backend while keeping Repository Intelligence language-agnostic (`Tree-sitter` + specialized analyzers such as `Roslyn` for C#).

---

## Completed documentation

- [x] Initial project overview recorded.
- [x] Problem and proposed solution documented.
- [x] Context source inventory recorded.
- [x] Context Engine initial direction and 3-layer Context Management documented.
- [x] Decision Engine initial direction documented.
- [x] Product principles recorded (Principles 1–18).
- [x] Open, deferred, and confirmed decisions classified in `docs/04_DISCOVERY/OPEN_QUESTIONS.md`.
- [x] Agent guidance and iterative development workflow updated in `AGENTS.md` and `docs/01_PROJECT_GOVERNANCE/AGENT_GUIDE.md`.
- [x] Confirmed technology stack baseline recorded (`2026-12-10`).
- [x] Development roadmap created in `docs/DEVELOPMENT_ROADMAP.md` (Phases 0–13; Phase 0 `Ready`, Phases 1–13 `Not Started`).
- [x] `PROGRESS.md` transitioned to an implementation-oriented tracker.

---

## Update log

### 2026-12-27 — S1 Scoring Integrity Corrective Implementation (`Partially Verified`)

- **Worked on:** Implemented S1 Scoring Integrity corrective fixes across `scoring-model.ts`, `behavioral-reasoning.service.ts`, `decision-engine.service.ts`, `decision-engine.spec.ts`, `decision-engine.integration.spec.ts`, and `repository-dashboard.component.spec.ts`, and synchronized `DECISION_ENGINE.md`, `PRODUCT_PRINCIPLES.md`, `PRODUCT_ALIGNMENT_ROADMAP.md`, `PROGRESS.md`, and `OPEN_QUESTIONS.md`.
- **Implemented:** Deterministic boundary normalization (`resolveCanonicalAiDimension` & `normalizeAiFindingDimension`) preventing identical AI findings/evidence from swinging aggregate scores (`>= 45%` weight) or escaping into non-`rich` `business_compliance` while preserving real semantic distinctions, severity, confidence, and recommendation gates; corrected `business_compliance` non-`rich` rationale to report `actionableCount` instead of implying zero concerns; and added regression specs covering `0.44`/`0.45` weight boundary, `score: null` + `approve`, unresolved critical on `null` dimension, PostgreSQL `evaluatePrRevision`, dimension-routing invariance, and `RepositoryDashboardComponent` `'Not scored'` vs `'81/100'` list badges.
- **Verified / Remaining:** Backend `tsc --noEmit`, `eslint`, `nest build`, full Jest (`21/21` suites, `61/61` tests), Angular `ng build` + Karma (`5/5`), PostgreSQL `pr_reviews.score` (`is_nullable: YES`), Docker rebuild (`/health/ready` `ok`), and live `HRMS PR #1` rerun (`job b7b8c5d3`: `status: partial`, `score: null`, `scoreStatus: 'not_scored'`, `evaluatedWeightRatio: 0.1`, `change_risk: 40/100`, `recommendation: needs_review`, `aiChangeSummary: true`, graceful fallback under Gemini HTTP `503` on `ai_reasoning`). S1 remains `Partially Verified` pending live full-AI behavioral rerun and interactive Chrome E2E sign-off.

### 2026-12-27 — Milestone S1 Verified (`Decision Integrity`)

- **Discussed / Worked on:** Implemented and verified Milestone `S1` (`Decision Integrity`) across `DecisionEngine` (`decision-engine.types.ts`, `scoring-model.ts`, `decision-engine.service.ts`), unit tests (`decision-engine.spec.ts`), and the Angular UI (`api.models.ts`, `styles.scss`, `pr-review-dashboard.component.html`, `pr-review-dashboard.component.spec.ts`).
- **Implemented:** Separated `aiChangeSummary`, `aiBehavioralReasoning` (`aiReasoning`), `aiEvidenceVerification`, `deterministicAnalysis`, `executionVerification`, and `evidenceCategories` (`static`, `execution`, `reasoning`); removed unexecuted numeric scores (`score: null` on unexecuted `technical_correctness`, `logic_behavior`, `code_quality`, and `test_confidence`); gated `sufficientForApproval` on passing `test` execution (`AI + build` without tests routes to `needs_review`); capped secondary numeric score on unverified PRs (`<= 59` without execution, `<= 74` without tests) while preventing unverified scores from falsely triggering `request_changes`; and surfaced `Primary Recommendation` + secondary muted `Score` + separate `AI Summary` / `Behavioral AI` badges in Angular.
- **Verified:** Backend `tsc --noEmit`, `eslint`, `nest build`, full Jest suite (`21/21` suites, `53 passed` including `S1` coverage/approval tests), Angular `ng build` + Karma (`3/3`), and live Docker `HRMS PR #1` async rerun (`job 5217b6f8-b524-4dbe-b628-ffff48189fa0`, shifting from audit baseline `81/100` with `logic_behavior: 100` & `test_confidence: 80` to `40/100 needs_review` with `null` unexecuted dimensions and `test_confidence: not_evaluated`). `S2` is now `Ready` (`Not Started`).

### 2026-12-27 — Post-A6 Acceptance Audit & Stabilization Track (`S1`–`S6`) Planned

- **Discussed / Audited:** Completed read-only Post-A6 System and Product Acceptance Audit on commit `dd2b38d` (`docs/POST_A6_SYSTEM_PRODUCT_ACCEPTANCE_AUDIT.md`) alongside benchmark `HRMS PR #1` (`9cf971834d`, run `706e770f`, job `63788e22`).
- **Audit Conclusion:** System demonstrates a functioning AI-assisted workflow (`81/100 needs_review` instead of `91/100 approve_with_comments`, grounded `ResignationsController` & `ResignationMapper` catches, verified citations), with `A2` and `A5` accepted and `A1`/`A3`/`A4`/`A6` partially verified. Remaining correctness, coverage, scoring, feedback `ruleKey`, context-freshness, toolchain execution, and security-default gaps prevent product acceptance and production readiness.
- **Planned Stabilization Track (`S1`–`S6`):** Formally added `S1`–`S6` to `docs/PRODUCT_ALIGNMENT_ROADMAP.md` and `DECISION_ENGINE.md`. **Next planned task:** `S1 — Decision Integrity` (`Ready`, `Not Started`). No application code or S1–S6 implementation started.

### 2026-12-27 — Milestone A6 Implemented (`Testing` — Asynchronous UI & Decision Experience)

- **Discussed / Worked on:** Implemented Milestone `A6` across the Angular frontend (`api.models.ts`, `pr-review-api.service.ts`, `styles.scss`, `repository-dashboard.component.{ts,html,spec.ts}`, `pr-review-dashboard.component.{ts,html,spec.ts}`).
- **Implemented:** Non-blocking async review execution (`POST /reviews/enqueue/:prRevisionId` + `watchReviewJob` polling `GET /reviews/jobs/:jobId`) across `Run Review`, `Re-run`, and `Re-run Review` triggers with live job status indicators; `Recommendation Rationale` banner; `Semantic Change Summary & Walkthrough` (`Review Walkthrough` + `Modified Contracts` + `Risk Hypotheses`); separated `Verified`, `Partially Verified`, and `Unverified` dimension sections; risk-explained `Behavioral Risk & Impact Exposure` lanes; and rejected AI candidate auditability in limitations.
- **Verified / Remaining:** Angular production `ng build`, Karma `ChromeHeadless` (`3/3`), live Docker frontend serving (`main-YYA7PAQI.js`), and live Docker async worker execution on `HRMS PR #1` (`jobId: 63788e22-952d-4f17-941b-5fadff074b2c`, `queued -> running -> completed`, `recommendation: needs_review`, `score: 81`, `6` findings, `aiUsed: true`) all passed. Live Chrome DevTools verification could not attach (`DevToolsActivePort` missing / Chrome remote debugging disabled on host) and remains pending user or browser inspection at `http://localhost:4200`.

### 2026-12-27 — Milestone A5 Verified (`Evidence Verification & Confidence Calibration`)

- **Discussed / Worked on:** Implemented Milestone `A5` across `DecisionEngine` (`finding-evidence-verifier.service.ts`, `decision-engine.types.ts`, `decision-engine.service.ts`, `decision-engine.module.ts`, `behavioral-reasoning.service.ts`), `RepositoryKnowledgeService.findSymbolsInFile` (`knowledge.repository.ts`, `repository-knowledge.service.ts`), `ReviewOrchestratorService.executeReview`, and Angular finding verification UI (`api.models.ts`, `pr-review-dashboard.component.html`, `pr-review-dashboard.component.spec.ts`).
- **Implemented:** Deterministic verification of AI finding candidates against Git file revisions (`headCommitSha` + `baseCommitSha` deletion fallback), line-range bounds, normalized code snippets (with `redactSecrets`), and indexed AST/Roslyn symbols; rejection or confidence downgrade of unsupported claims; calibration metrics (`evidenceCalibration`); and strict promotion of verified high-confidence `critical` AI findings into `confirmed_finding` blockers.
- **Verified:** Adversarial negative unit & PostgreSQL persistence integration tests (`decision-engine.spec.ts`, `decision-engine.integration.spec.ts`), backend `typecheck`, `lint`, `build`, full Jest suite (`21/21` suites, `51 passed`), Angular build & Karma (`3/3`), and live Docker `gemini-3.5-flash-lite` `HRMS PR #1` review (`evidenceCalibration`: `3 verified`, `0 downgraded`, `0 rejected`). `A6` is now `Ready` (`Not Started`).

### 2026-12-27 — Milestone A4 Verified (`Deep Behavioral Reasoning & Suggested Fixes`)

- **Discussed / Worked on:** Implemented Milestone `A4` across `DecisionEngine` (`behavioral-reasoning.service.ts`, `decision-engine.types.ts`, `decision-engine.service.ts`), `FeedbackLearningService.listRecentFeedbackNotes`, and the Angular findings dashboard (`api.models.ts`, `pr-review-dashboard.component.html`, `pr-review-dashboard.component.spec.ts`).
- **Implemented:** Multi-focus hypothesis-driven AI reasoning (`impl_security_data` + `caller_contract_tests`) across multi-batch rollover windows consuming `AiChangeUnderstanding`, high-signal context, `ImpactAnalysisReport`, and recent repository feedback notes; semantic finding overlap consolidation (`semanticDeduplicateFindings`); and `focusArea`, `suggestedFix`, and `verificationQuestion` fields on `ReviewFinding` rendered in finding cards.
- **Verified:** Backend `typecheck`, `lint`, `build`, and all `21` Jest suites (`50 passed`), Angular production build and Karma tests (`3/3`), and live Docker `gemini-3.5-flash-lite` review on `HRMS PR #1` (`d6616c91-9257-47ca-95b0-581d9315ca96`, `aiUsed: true`, `partialFailures: []`, 5 multi-focus AI findings with concrete `suggestedFix` and `verificationQuestion` covering `ResignationsController` role expansion, `ResignationRepository.GetByEmployeeIdAsync` ordering/multi-row selection, `GetByIdAsync` eager-load parity, frontend date serialization, and role test gaps). `A5` is now `Ready` (`Not Started`).

### 2026-12-27 — Milestone A3 Verified (`High-Signal Context Assembly`)

- **Discussed / Worked on:** Implemented Milestone `A3` across `ContextEngine` (`context-slicer.ts`, `context-budget.ts`, `context-engine.service.ts`), `ImpactAnalysis` (`impact-ranker.ts`, `impact-analysis.service.ts`), multi-batch rollover AI consumption (`ChangeUnderstandingService`, `DecisionEngineService`), and `JobsRepository` clock-skew retry timing.
- **Implemented / Verified:**
  - Replaced arbitrary top-of-file truncation with hunk-centered enclosing-symbol slicing (`sliceChangedFileContext`), call-site slicing (`sliceAroundLines`), cross-layer API/DTO contract matching (`extractContractSignals` + `ripgrep`), `file_context_v2` 64KB caching, symbol+filename test discovery, and proportional multi-batch seeding + `partitionBundleByBatches` rollover loops.
  - Added shared `isCallerLinkedToChangedFiles` & `isGenericIdentifier` filtering eliminating cross-module method/type collisions (`Status`, `ToDto`, `GetAllAsync`, `GetByEmployeeIdAsync`).
  - Backend `tsc --noEmit`, `eslint`, `nest build`, and Jest (`21/21` suites, `48/48` tests) passed against live PostgreSQL (`pr-review-worker` paused during DB tests).
  - Live `HRMS PR #1` (`9cf971834d`) verification: `19,860/24,000` tokens (`0` dropped items), retrieved `CreateResignationDto.cs`, `UpdateResignationDto.cs`, `IResignationRepository.cs`, and all 5 `Resignation*` handlers; impacted files dropped cleanly from `27` noisy files (`26` high-impact) to `10` verified domain/importer files; review completed with `aiUsed: true`, `91/100 needs_review`.
  - Marked `Milestone A3` as `Verified` and `Milestone A4 — Deep Behavioral Reasoning & Suggested Fixes` as `Ready` (`Not Started`).
- **Next:** Await approval to begin **Milestone A4 (`Deep Behavioral Reasoning & Suggested Fixes`)**.

### 2026-12-27 — Milestone A2 Verified (`AI-Powered Change Understanding`)

- **Discussed / Worked on:** Implemented Milestone `A2` (`ChangeUnderstandingService`, `AiChangeUnderstanding` persistence in `change_summary`, enriched `pr_metadata` diff/symbol summaries, `OpenAiCompatibleAdapter` JSON mode & `429` handling, gitignored `.env` Gemini wiring in `docker-compose.yml` + `ConfigModule` hermetic test isolation, and Angular Change Summary display).
- **Implemented / Verified:**
  - Backend `tsc --noEmit`, `eslint`, `nest build`, and Jest (`21/21` suites, `45/45` tests passing under hermetic `NODE_ENV=test`) plus Angular `ng build` and Karma (`3/3` passing).
  - Live Google Gemini verification (`gemini-3.5-flash-lite` via OpenAI-compatible endpoint) on `HRMS PR #1` (`9cf971834d`) completed cleanly with `status: completed`, `partialFailures: []`, `aiUsed: true`, `87/100 needs_review`, accurate `technicalSummary`/`inferredIntent`/`modifiedContracts`, risk hypotheses flagging `Hr` vs `HR` JWT role casing and `.Include(Employee)` tracking, and `2` grounded AI findings (`ResignationsController.cs:113`, `ResignationMapper.cs:16`).
  - Marked `Milestone A2` as `Verified` and `Milestone A3 — High-Signal Context Assembly` as `Ready` (`Not Started`).
- **Next:** Await approval to begin **Milestone A3 (`High-Signal Context Assembly`)**.

### 2026-12-25 — Milestone A1 Verified (`Epistemic Honesty & Graceful Degradation`)

- **Discussed / Worked on:** Implemented Milestone `A1` across `DecisionEngine`, `AiService`/`OpenAiCompatibleAdapter`, `ReviewWorkflow`, and `Angular` `PrReviewDashboardComponent`.
- **Implemented / Verified:**
  - Added `partially_evaluated` dimension status, structured `EvaluationCoverage`, approval sufficiency gating (`sufficientForApproval`), critical `potential_concern` → `needs_review` escalation, HTTP timeout (`30s`) + safe JSON parsing in AI adapter, and graceful `ai_reasoning` `partialFailures` degradation.
  - Updated `PrReviewDashboardComponent` to render `Evaluated`, `Partially Evaluated`, and `Not Evaluated` dimension states alongside live coverage chips.
  - Verified backend `tsc --noEmit`, `eslint`, `nest build`, Jest (`21/21` suites, `43/43` tests passing), Angular `ng build`, Karma/Jasmine (`3/3` passing), and live Docker Compose rebuild (`pr-review-api`, `pr-review-worker`, `pr-review-frontend`, `pr-review-postgres` healthy).
  - Live `HRMS PR #1` regression test (`9cf971834d`, AI disabled, no build/test runners) shifted cleanly from `91/100 approve_with_comments` to `73/100 needs_review` with `technical_correctness`/`logic_behavior`/`code_quality` marked `partially_evaluated` (`score: null`), `sufficientForApproval: false`, and explicit missing verification areas.
  - Marked `Milestone A1` as `Verified` and `Milestone A2 — AI-Powered Change Understanding` as `Ready` (`Not Started`).
- **Next:** Await approval to begin **Milestone A2 (`AI-Powered Change Understanding`)**.

### 2026-12-25 — Product Reality Review & Product-Alignment Track Established

- **Discussed / Worked on:** Conducted a comprehensive code, architecture, and live-PR audit (`HRMS PR #1`, commit `9cf971834dd5850dcfc1c2fd5ea8a45097614bb2`) comparing the verified Phase 0–11 technical implementation against the original product vision.
- **Documented:**
  - Created `docs/PRODUCT_REALITY_REVIEW.md` (vision baseline, component reality inventory, 10 critical intelligence findings, Product Gap Matrix, `HRMS PR #1` benchmark, and product direction).
  - Created `docs/PRODUCT_ALIGNMENT_ROADMAP.md` (Product-Alignment Track Milestones `A1`–`A6`).
  - Updated `AGENTS.md`, `AGENT_GUIDE.md`, `PROJECT_OVERVIEW.md`, `PRODUCT_PRINCIPLES.md`, `DEVELOPMENT_ROADMAP.md`, `CONTEXT_ENGINE.md`, `DECISION_ENGINE.md`, and `PROGRESS.md` without modifying application code, database schemas, or dependencies.
- **Checkpoint:**
  - Historical baseline (`Phase 0`–`Phase 11`, including `Phase 1` and `Phase 2`) remains `Verified` with a functioning end-to-end technical pipeline.
  - Product-Alignment Track is now active; **Milestone `A1 — Epistemic Honesty & Graceful Degradation`** is `Ready` (`Not Started`).
- **Next:** Begin **Milestone A1 (`Epistemic Honesty & Graceful Degradation`)** upon approval.

### 2026-12-25 — Phase 11 Security and Reliability Verified

- **Discussed / Worked on:** Implemented Phase 11 (`009_security_reliability.sql`, `SecurityModule`, `SecurityAuthGuard`, `SecurityService` with hashed API tokens, rotation/revocation & tenant/repo access isolation, `SecurityAuditService`, `redactSecrets` on cache/evidence snippets/AI egress, `path-sanitizer` hardening in `GitService`, `JobsRepository.requeueStaleJobs`, repository data purge, and `git` inside Docker backend).
- **Implemented / Verified:**
  - `tsc --noEmit`, `eslint` (0 errors, 0 warnings), `nest build`, and `jest` (21 suites, 40/40 tests passing against live PostgreSQL).
  - Verified secret redaction, path-traversal/Git option-injection rejection, and AI egress redaction + audit logging in [security.spec.ts](app/backend/test/security.spec.ts).
  - Verified HTTP `401`/`403` auth & tenant isolation, token rotation, cache secret redaction, stale job lock recovery, audit logs, and repository purge in [security.integration.spec.ts](app/backend/test/security.integration.spec.ts).
  - Rebuilt Docker `backend-api` & `backend-worker` with `git 2.56.1` and verified `/api/health/ready`.
  - Marked `Phase 11 — Security and Reliability` as `Verified` and `Phase 12 — Performance and Scalability` as `Ready`.
- **Next:** Begin `Phase 12 — Performance and Scalability`.

### 2026-12-25 — Phase 10 Feedback and Learning Verified

- **Discussed / Worked on:** Implemented Phase 10 (`008_feedback_learning.sql`, `FeedbackLearningRepository`, `FeedbackLearningService`, `FeedbackLearningController`, controlled calibration integration in `DecisionEngineService`, and `ContextHistory` feedback linking).
- **Implemented / Verified:**
  - `tsc --noEmit`, `eslint` (0 errors, 0 warnings), `nest build`, and `jest` (19 suites, 36/36 tests passing against live PostgreSQL).
  - Verified protected safety-rule enforcement (`det-secret`, `det-check:*` cannot be suppressed) in [feedback-learning.spec.ts](app/backend/test/feedback-learning.spec.ts).
  - Verified historical feedback analytics, controlled calibration recommendation/application, preservation of critical blockers, and reversible calibration toggling in [feedback-learning.integration.spec.ts](app/backend/test/feedback-learning.integration.spec.ts).
  - Rebuilt Docker `backend-api` & `backend-worker` and verified `/api/health/ready`.
  - Marked `Phase 10 — Feedback and Learning` as `Verified` and `Phase 11 — Security and Reliability` as `Ready`.
- **Next:** Begin `Phase 11 — Security and Reliability`.

### 2026-12-25 — Phase 9 Developer Experience Verified

- **Discussed / Worked on:** Ran live Docker Compose verification for `Phase 9 — Developer Experience` (`postgres`, `backend-api`, `backend-worker`, `frontend`).
- **Implemented / Verified:**
  - `docker compose up -d --build` built and started `pr-review-postgres`, `pr-review-api`, `pr-review-worker`, and `pr-review-frontend`.
  - Applied `007_review_feedback.sql` via `migrate.js` against live PostgreSQL.
  - Verified `http://localhost:4200` (HTTP `200`) and Nginx `/api/` proxy (`http://localhost:4200/api/health/ready` → `{"status":"ok","service":"pr-review-engine-api","database":"connected"}`).
  - Re-ran backend `jest` against live PostgreSQL (`17/17` suites, `33/33` tests passing, including Phase 9 list & feedback persistence checks) alongside Angular Karma/Jasmine (`3/3` passing).
  - Marked `Phase 9 — Developer Experience` as `Verified` and `Phase 10 — Feedback and Learning` as `Ready`.
- **Next:** Begin `Phase 10 — Feedback and Learning`.

### 2026-12-25 — Phase 9 Developer Experience implemented (live Docker/DB verification pending)

- **Discussed / Worked on:** Implemented Phase 9 (`app/frontend/` Angular 19 app with `RepositoryDashboardComponent`, `PrReviewDashboardComponent`, `PrReviewApiService`, `proxy.conf.json`, `nginx.conf`, `Dockerfile`, `docker-compose.yml` `frontend` service, plus backend CORS, `GET /repositories/:id/revisions`, `GET /pull-requests/repository/:repositoryId`, and `007_review_feedback.sql` feedback endpoints).
- **Implemented / Verified:**
  - Backend `tsc --noEmit`, `eslint`, and `nest build` passed. (`localhost:5432` was unreachable because Docker Desktop is not running, so live DB integration assertions were skipped by `dbAvailable` guard.)
  - Angular `ng build` succeeded and Karma/Jasmine `ChromeHeadless` unit tests passed (`3/3`: `AppComponent`, `RepositoryDashboardComponent`, `PrReviewDashboardComponent`).
  - `docker compose config -q` passed.
  - Marked `Phase 9 — Developer Experience` as `Testing` until Docker Desktop is started for live `007` migration + Docker stack verification.
- **Next:** Start Docker Desktop, run `docker compose up -d --build`, run `migrate.js`, re-run backend integration tests against live PostgreSQL, and verify `http://localhost:4200`.

### 2026-12-18 — Phase 8 End-to-End Review Workflow Verified

- **Discussed / Worked on:** Implemented Phase 8 (`006_review_workflow.sql`, durable PostgreSQL `FOR UPDATE SKIP LOCKED` `JobsModule`, `ReviewWorkflowRepository`, `ReviewOrchestratorService`, `ReviewWorkerRunner`, `ReviewWorkflowController`, and Docker worker polling config).
- **Implemented / Verified:**
  - `tsc --noEmit`, `eslint` (0 errors, 0 warnings), `nest build`, and `jest` (17 suites, 33/33 tests passing).
  - Verified full 4-engine PR review orchestration via durable PostgreSQL jobs, partial-failure tolerance (`status: 'partial'`), and transient job retry recovery in [review-workflow.integration.spec.ts](app/backend/test/review-workflow.integration.spec.ts).
  - Rebuilt and verified `docker compose` (`pr-review-postgres`, `pr-review-api`, `pr-review-worker`).
  - Marked `Phase 8 — End-to-End Review Workflow` as `Verified` and `Phase 9 — Developer Experience` as `Ready`.
- **Next:** Begin `Phase 9 — Developer Experience` (`Angular` application).

### 2026-12-18 — Phase 7 Decision Engine Verified

- **Discussed / Worked on:** Implemented Phase 7 (`AiModule` with `OpenAiCompatibleAdapter` + `AiService`, `decision-engine.types`, `deterministic-evaluator`, hybrid `scoring-model` with critical blocker override, `DecisionEngineService`, `DecisionEngineController`).
- **Implemented / Verified:**
  - `tsc --noEmit`, `eslint` (0 errors, 0 warnings), `nest build`, and `jest` (16 suites, 32/32 tests passing).
  - Verified missing-context non-penalty, critical finding override (`blockerOverrideApplied` + `request_changes` despite high aggregate score), diff pattern line citations, and AI finding file-grounding validation in [decision-engine.spec.ts](app/backend/test/decision-engine.spec.ts).
  - Verified live Context + Impact + Decision evaluation in [decision-engine.integration.spec.ts](app/backend/test/decision-engine.integration.spec.ts).
  - Marked `Phase 7 — Decision Engine` as `Verified` and `Phase 8 — End-to-End Review Workflow` as `Ready`.
- **Next:** Begin `Phase 8 — End-to-End Review Workflow`.

### 2026-12-18 — Phase 6 Impact Analysis Verified

- **Discussed / Worked on:** Added `findReverseDependents` to Repository Intelligence (`KnowledgeRepository` + `RepositoryKnowledgeService`) and implemented Phase 6 (`impact-analysis.types`, `impact-ranker`, `ImpactAnalysisService`, `ImpactAnalysisController`, `ImpactAnalysisModule`).
- **Implemented / Verified:**
  - `tsc --noEmit`, `eslint` (0 errors, 0 warnings), `nest build`, and `jest` (14 suites, 27/27 tests passing).
  - Verified impact ranking, component extraction, and evidence explanations in [impact-analysis.spec.ts](app/backend/test/impact-analysis.spec.ts).
  - Verified multi-module direct callers, transitive dependents, affected tests, component aggregation, and unrelated-module exclusion via Repository Intelligence in [impact-analysis.integration.spec.ts](app/backend/test/impact-analysis.integration.spec.ts).
  - Marked `Phase 6 — Impact Analysis` as `Verified` and `Phase 7 — Decision Engine` as `Ready`.
- **Next:** Begin `Phase 7 — Decision Engine`.

### 2026-12-18 — Phase 5 Context Engine Verified

- **Discussed / Worked on:** Implemented Phase 5 (`005_context_engine.sql`, `context-budget`, `ContextBatchingService`, `ContextEngineRepository`, `ContextEngineService`, `ContextEngineController`).
- **Implemented / Verified:**
  - `tsc --noEmit`, `eslint` (0 errors, 0 warnings), `nest build`, and `jest` (12 suites, 24/24 tests passing).
  - Verified deduplication, token budget selection, 420-file directory-grouped batching, and rollover state in [context-engine.spec.ts](app/backend/test/context-engine.spec.ts).
  - Verified diff-first context assembly (diffs, changed files, callers, callees, related tests, PR metadata, limitations), commit-specific session isolation, `content_hash` cache hit/invalidation, retry limits, and independent session expiration cleanup in [context-engine.integration.spec.ts](app/backend/test/context-engine.integration.spec.ts).
  - Marked `Phase 5 — Context Engine` as `Verified`; next phase is `Phase 6 — Impact Analysis` (`Ready`).
- **Next:** Begin `Phase 6 — Impact Analysis`.

### 2026-12-18 — Phase 4 Git and PR Integration Verified

- **Discussed / Worked on:** Implemented Phase 4 (`004_pr_integration.sql`, `parseUnifiedDiff`, `GitService.diffRevisions`, `GitProviderAdapter` + `GitHubProviderAdapter`, `PrSymbolMapper`, `PrIntegrationRepository`, `PrIntegrationService`, `PrIntegrationController`, and advisory-lock serialization in `MigrationService`).
- **Implemented / Verified:**
  - `tsc --noEmit`, `eslint` (0 errors, 0 warnings), `nest build`, and `jest` (10 suites, 21/21 tests passing).
  - Verified unified diff parsing and GitHub HMAC-SHA256 webhook verification/normalization in [pr-integration.spec.ts](app/backend/test/pr-integration.spec.ts).
  - Verified real Git branch diffs, exact changed-line-to-symbol mapping, and revision superseding on new commits in [pr-integration.integration.spec.ts](app/backend/test/pr-integration.integration.spec.ts).
  - Marked `Phase 4 — Git and PR Integration` as `Verified`, and `Phase 5` & `Phase 6` as `Ready`.
- **Next:** Begin `Phase 5 — Context Engine`.

### 2026-12-18 — Phase 3 Repository Knowledge and Search Verified

- **Discussed / Worked on:** Approved minimal Phase 3.1 persistence design (`003_repository_knowledge.sql`) and implemented Phase 3 (`KnowledgeRepository`, `RipgrepSearchService` via `@vscode/ripgrep`, `RepositoryKnowledgeService`, and controller query endpoints).
- **Implemented / Verified:**
  - `tsc --noEmit`, `eslint` (0 errors, 0 warnings), `nest build`, and `jest` (8 suites, 18/18 tests passing).
  - Verified incremental indexing (`reusedFilesCount` vs. `parsedFilesCount`), revision-aware freshness, symbol search, caller/callee lookup, bounded graph-like traversal, and `ripgrep` text search in [repository-knowledge.integration.spec.ts](app/backend/test/repository-knowledge.integration.spec.ts).
  - Marked `Phase 3 — Repository Knowledge and Search` as `Verified` and `Phase 4 — Git and PR Integration` as `Ready`.
- **Next:** Begin `Phase 4 — Git and PR Integration`.

### 2026-12-15 — Phase 2 Code Understanding Verified

- **Discussed / Worked on:** Implemented Phase 2 (`language-detector`, `LanguageAnalyzer` interface, `TreeSitterAnalyzer` using `web-tree-sitter@0.20.8` + `tree-sitter-wasms`, standalone `.NET 8` `RoslynAnalyzer` CLI tool + TypeScript bridge, and `CodeUnderstandingService`).
- **Implemented / Verified:**
  - `tsc --noEmit`, `eslint` (0 errors, 0 warnings), `nest build`, and `jest` (7 suites, 17/17 tests passing).
  - Verified TypeScript and Python AST symbol/import/reference extraction with `TreeSitterAnalyzer` and cross-file C# semantic symbol/reference resolution with `RoslynAnalyzer` in [code-understanding.spec.ts](app/backend/test/code-understanding.spec.ts).
  - Marked `Phase 2 — Code Understanding` as `Verified` and `Phase 3 — Repository Knowledge and Search` as `Ready`.
- **Next:** Begin `Phase 3 — Repository Knowledge and Search`.

### 2026-12-15 — Phase 1 Repository Intelligence Foundation Verified

- **Discussed / Worked on:** Implemented Phase 1 (`002_repository_intelligence_foundation.sql`, `GitService`, `content-hasher`, `RepositoryScannerService`, `RepositoryIntelligenceRepository`, `RepositoryIntelligenceService`, `RepositoryIntelligenceController`).
- **Implemented / Verified:**
  - `tsc --noEmit`, `eslint` (0 errors, 0 warnings), `nest build`, and `jest` (6 suites, 13/13 tests passing).
  - Verified multi-branch/multi-commit Git scanning and `.gitignore` handling in [git-scanner.spec.ts](app/backend/test/git-scanner.spec.ts).
  - Verified live PostgreSQL persistence and idempotent re-scan (no duplicate revision/file rows) in [repository-intelligence.integration.spec.ts](app/backend/test/repository-intelligence.integration.spec.ts).
  - Marked `Phase 1 — Repository Intelligence Foundation` as `Verified` and `Phase 2 — Code Understanding` as `Ready`.
- **Next:** Begin `Phase 2 — Code Understanding`.

### 2026-12-15 — Phase 0 Development Foundation Verified

- **Discussed / Worked on:** Ran live Docker Compose verification for `postgres`, `backend-api`, and `backend-worker`.
- **Implemented / Verified:**
  - `docker compose up -d --build` started `pr-review-postgres` (healthy), `pr-review-api`, and `pr-review-worker`.
  - Applied `001_initial_schema.sql` via `migrate.js` against live PostgreSQL.
  - `GET /health` returned `{"status":"ok","service":"pr-review-engine-api"}` and `GET /health/ready` returned `{"status":"ok","service":"pr-review-engine-api","database":"connected"}`.
  - `pr-review-worker` logged `"Worker context initialized"` cleanly.
  - Marked `Phase 0 — Development Foundation` as `Verified` and `Phase 1 — Repository Intelligence Foundation` as `Ready`.
- **Next:** Begin `Phase 1 — Repository Intelligence Foundation`.

### 2026-12-15 — Phase 0.4 Docker setup created (live verification pending Docker Desktop)

- **Discussed / Worked on:** Created `.env.example`, `app/backend/.dockerignore`, `app/backend/Dockerfile`, and `docker-compose.yml` (`postgres:16-alpine`, `backend-api`, `backend-worker`).
- **Implemented / Verified:** `docker compose config -q` passed (`docker-compose.yml valid`). `docker compose up -d --build` could not run because the Docker Desktop Linux engine pipe (`//./pipe/dockerDesktopLinuxEngine`) is not running.
- **Next:** Start Docker Desktop and run `docker compose up -d --build`, `db:migrate`, and `/health` + `/health/ready` checks to mark Phase 0 `Verified`.

### 2026-12-15 — Phase 0.3 PostgreSQL, config, logging & testing complete

- **Discussed / Worked on:** Implemented typed Zod environment validation (`ConfigModule`), structured Pino logging (`LoggingModule`), `PostgreSQL` pool & SQL migration runner (`DatabaseModule`, `MigrationService`, `001_initial_schema.sql`), baseline `AppError` & global exception filter (`ErrorsModule`), `/health/ready` DB readiness check, and ESLint 9 config.
- **Implemented / Verified:** `tsc --noEmit`, `eslint` (0 errors, 0 warnings), `nest build`, and `jest` (4 suites, 11/11 tests passing with mocked `pg` pool). Live PostgreSQL connectivity and Docker verification remain for Phase 0.4.
- **Next:** Complete `Phase 0.4 — Docker setup & foundation verification`.

### 2026-12-15 — Docs/App reorganization & Phase 0.2 NestJS initialization

- **Discussed / Worked on:** Moved project documentation into `docs/` (keeping `AGENTS.md` and `README.md` at root with updated `docs/` links), created `app/backend/`, and initialized the Phase 0.2 NestJS modular backend (`AppModule`, `WorkerModule`, `HealthModule`, `infrastructure/*`, and `modules/*` boundaries).
- **Implemented / Verified:** `app/backend/` TypeScript/NestJS skeleton builds cleanly (`tsc --noEmit`, `nest build`) and passes `jest` (`test/app.spec.ts`: 2/2 tests passed).

### 2026-12-15 — NestJS confirmed & Phase 0.1 repository inspection

- **Discussed / Worked on:** Finalized `NestJS` as the backend framework across project documentation and completed Phase 0.1 repository inspection and modular backend structure planning.
- **Decided (`Confirmed`):** `NestJS` is confirmed as the backend framework (`Fastify` removed from open questions).
- **Implemented / Verified:** `None` (no application code, `package.json`, or project scaffolding created yet; Phase 0.1 is inspection and planning only).
- **Next:** Obtain approval to begin `Phase 0.2 — NestJS application initialization`.

### 2026-12-10 — Development roadmap created

- **Discussed / Worked on:** Structuring the full product development lifecycle into actionable phases (`Phase 0` through `Phase 13`) in `docs/DEVELOPMENT_ROADMAP.md`.
- **Decided (`Confirmed`):** Adopted `docs/DEVELOPMENT_ROADMAP.md` as the single source of truth for phase tracking (`Plan → Implement → Test → Observe → Evaluate → Refine → Verify → Integrate`).
- **Implemented / Verified:** `None` (`Phase 0 — Development Foundation` is `Ready`; `Phase 1`–`Phase 13` are `Not Started`; no application code or scaffolding created).
- **Next:** Begin `Phase 0 — Development Foundation` (decide `NestJS` vs. `Fastify` and initialize the `TypeScript` / `Node.js LTS` modular backend).

### 2026-12-10 — Technology stack baseline confirmed

- **Discussed / Worked on:** Finalizing the initial technology baseline and modular architecture approach while keeping repository analysis language-agnostic.
- **Decided (`Confirmed`):**
  - Technology baseline: `TypeScript`, `Node.js (LTS)`, `Angular`, `PostgreSQL`, `Tree-sitter`, `Roslyn` (C# semantic analysis), `Git CLI`, `ripgrep` and indexed search, provider-independent AI adapter, and `Docker`.
  - Modular backend first (API and background worker responsibilities logically separated; on-demand PR review workflow; relational storage + graph-like traversal initially).
  - Added Principle 18 (`PRODUCT_PRINCIPLES.md`) for modular, language-agnostic analysis with specialized analyzers.
- **Implemented / Verified:** `None` (all four modules remain `Ready for implementation`).
- **Open / Deferred:** `NestJS` versus `Fastify` (`Open`); durable PostgreSQL-backed job-processing mechanism (`Open` / `Deferred` dedicated queue); `Rust`, `Go`, `Python`, `Redis`, dedicated message broker, graph database, and microservices (`Deferred`, not rejected).
- **Next:** Decide `NestJS` vs. `Fastify` (or evaluate as needed) and begin implementing and testing the first foundational module (`Repository Intelligence`).

### 2026-12-10 — Shift to iterative module-by-module implementation

- **Discussed:** Transitioning from extensive architecture discovery to iterative module-by-module implementation (`Build → Observe → Evaluate → Refine → Integrate`), clarifying boundaries across Repository Intelligence, Context Engine, Impact Analysis, and Decision Engine.
- **Decided (`Confirmed`):**
  - Adopted the `Build → Observe → Evaluate → Refine → Integrate` iterative workflow.
  - Confirmed Repository Intelligence as a shared, source-code-first, incremental foundation.
  - Confirmed Impact Analysis consumes Repository Intelligence rather than owning a separate repository model.
  - Confirmed Context Engine maintains distinct boundaries between persistent Repository Intelligence, Reusable Context Cache, and temporary PR Context Sessions, with revision/content freshness validation.
  - Confirmed Decision Engine implements confirmed evaluation capabilities first while keeping unresolved scoring details deferred until practical evaluation provides evidence.
- **Proposed:** Retained earlier Context Management proposals (7-day session retention default, batch sizing, rollover, retry policies) without prematurely finalizing them.
- **Deferred:** Unresolved scoring, batching, cache invalidation, checkpointing, technology stack, and security/compliance questions remain `Deferred` in `docs/04_DISCOVERY/OPEN_QUESTIONS.md`.
- **Next:** Begin implementing and testing the first foundational module (`Repository Intelligence`) and observe runtime outputs.

### 2026-12-01 — Context Management discovery update

- **Discussed:** Context Management architecture, large PR processing (including 400+ file PRs), context rollover, failure handling and recovery, retention/cleanup policies, and the boundary between Context Engine and Decision Engine.
- **Decided:** None (architectural and operational directions remain `Proposed` or `Open` in discovery; guiding principles were added to `PRODUCT_PRINCIPLES.md`).
- **Proposed:**
  - *Architectural direction:* Hybrid Context Management with an Ephemeral-First approach across three independent layers (`PR Context Session`, `Reusable Context Cache`, `Context History`).
  - *Large-PR & capacity handling:* Batch-Based Context Processing and Context Rollover (preserving original evidence and intermediate results rather than relying solely on summaries).
  - *Failure handling:* Configurable retries, retryable vs. permanent failure distinction, checkpoint avoidance of duplicate work, and graceful failure messaging.
  - *Initial default:* 7-day default retention for temporary `PR Context Session` data with automated scheduled cleanup.
  - *Future consideration:* Configurable retention windows that may vary by subscription plan.
- **Open:** Dynamic batch sizing, related-file grouping, context rollover preservation details, cache identity/invalidation, checkpoint storage, failure classification, and detailed per-layer retention policies (recorded in `docs/04_DISCOVERY/OPEN_QUESTIONS.md`).
- **Next:** Define the minimum viable context sources and the first Context Engine discovery workflow from a PR diff, and decide whether to un-defer security and permissions discovery.

### 2026-11-25 — Initial documentation baseline

- Captured the problem statement and product vision from discussion.
- Recorded Context Engine and Decision Engine as the two initial pillars.
- Documented candidate context sources.
- Recorded principles for missing context, evidence, and uncertainty.
- Kept scoring, technology, framework, and security decisions open or deferred.

---

## How to update this file

For each meaningful development or discussion session:
1. Update the **Module implementation tracker** and **Implementation pipeline buckets** only when actual code, tests, or verification evidence exists.
2. Add a dated entry to the **Update log** containing:
   - **Discussed / Worked on:** what module or topic was explored.
   - **Decided (`Confirmed`):** only explicit decisions; otherwise write `None`.
   - **Implemented / Verified:** actual modules built or tests verified (with evidence); otherwise write `None`.
   - **Newly Identified / Deferred:** new questions recorded in `docs/04_DISCOVERY/OPEN_QUESTIONS.md`.
   - **Next:** one concrete next step.
