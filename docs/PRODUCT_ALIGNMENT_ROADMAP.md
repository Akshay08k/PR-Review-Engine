# PR Review Engine — Product Alignment Roadmap

> Single source of truth for the Product-Alignment Track (Milestones `A1`–`A6`) addressing the intelligence, reasoning, verification, and epistemic-honesty gaps identified in `docs/PRODUCT_REALITY_REVIEW.md`.
>
> **Relationship to `docs/DEVELOPMENT_ROADMAP.md`:** Phases 0–13 in `docs/DEVELOPMENT_ROADMAP.md` remain intact as the historical record of foundational technical implementation. Product readiness is governed by demonstrated review intelligence under Milestones `A1`–`A6`, not merely completed infrastructure phases.

---

## Current Tracking Summary

- **Overall Current Track:** `Post-A6 Stabilization Track` (`S1`–`S6`, initiated after the `2026-12-27` audit in `docs/POST_A6_SYSTEM_PRODUCT_ACCEPTANCE_AUDIT.md`)
- **Next Active Milestone:** `S2 — Feedback and Context Correctness` (`Ready`, `Not Started`)
- **Completed Stabilization Milestones:** `S1` (`Verified` `2026-12-27`)
- **Product-Alignment Baseline (`A1`–`A6`):** `A1`–`A5` implementation records `Verified`, `A6` in `Testing` (per `2026-12-27` Post-A6 audit at commit `dd2b38d`: `A2` and `A5` are accepted/verified; `A1`, `A3`, `A4`, and `A6` remain partially verified with stabilization items tracked in `S1`–`S6`)
- **Reference Acceptance Benchmark:** `HRMS PR #1` (`9cf971834dd5850dcfc1c2fd5ea8a45097614bb2` — *"Made Resignation Dynamic"*)
- **Last Updated:** `2026-12-27`

---

## Milestone Overview

| Milestone | Name | Dependencies | Status |
|---|---|---|---|
| **A1** | Epistemic Honesty & Graceful Degradation | Phase 0–11 Baseline | `Verified` |
| **A2** | AI-Powered Change Understanding | A1 | `Verified` |
| **A3** | High-Signal Context Assembly | A2 | `Verified` |
| **A4** | Deep Behavioral Reasoning & Suggested Fixes | A2, A3 | `Verified` (`2026-12-27`) |
| **A5** | Evidence Verification & Confidence Calibration | A4 | `Verified` (`2026-12-27`) |
| **A6** | Reviewer Experience & Asynchronous Workflow | A1–A5 | `Testing` (`Implemented` `2026-12-27`) |

---

## Milestone A1 — Epistemic Honesty & Graceful Degradation

### 1. Objective
Make review scores, evaluation dimension statuses, and recommendations accurately represent the evidence actually available and verified during a PR review.

### 2. Scope
- Introduce `partially_evaluated` alongside `evaluated` and `not_evaluated` on evaluation dimensions.
- Stop assigning `100/100` `evaluated` scores when no meaningful verification occurred (e.g., neither deterministic toolchain checks nor AI reasoning inspected the dimension).
- Track evaluation coverage independently for deterministic checks and AI reasoning.
- Distinguish `build`, `typecheck`, `test`, `static_analysis`, and `AI` coverage explicitly in evaluation metadata.
- Require sufficient verification coverage before emitting `approve` or `approve_with_comments` recommendations.
- Preserve confirmed `critical` and `high` finding blocker behavior (`request_changes`).
- Keep `potential_concern` findings clearly distinguishable from `confirmed_finding` defects.
- Gracefully handle optional AI provider failures (network/timeout/5xx/invalid JSON) without aborting the review.
- Preserve deterministic findings when AI fails or is unconfigured (`status: 'partial'` / explicit coverage limitation).
- Display evaluation coverage honestly in the Angular frontend.

### 3. Existing Components to Reuse
- `scoring-model.ts`, `deterministic-evaluator.ts`, `decision-engine.types.ts`, `decision-engine.service.ts`, `pr-review-dashboard.component.html`.

### 4. Dependencies
- Existing Phase 0–11 implementation (`Ready`).

### 5. Expected Deliverables
- Coverage-aware Decision Engine scoring and recommendation logic.
- Resilient optional AI error handling with deterministic preservation.
- Honest dimension evaluation badges and coverage summary in Angular UI.

### 6. Acceptance Criteria
- `HRMS PR #1` (`9cf971834d`) with AI disabled and no build/test checks **must not** receive `91/100 Approve With Comments`.
- Recommendation **must** be `needs_review` when meaningful verification coverage is insufficient.
- Unevaluated dimensions **must not** be presented as verified correctness (`100/100 evaluated`).
- Confirmed critical findings still trigger `request_changes` via critical blocker override.
- Potential critical concerns require human review rather than automatic confirmed-defect treatment.
- External AI failure does not discard or crash the deterministic review result.
- Frontend visibly distinguishes `evaluated`, `partially_evaluated`, and `not_evaluated`.

### 7. Verification Strategy
- Decision Engine unit tests (`decision-engine.spec.ts`), AI failure/fallback tests, full backend Jest suite, and live `HRMS PR #1` before/after comparison.

### 8. Status
`Verified` (`scoring-model.ts`, `decision-engine.types.ts`, `decision-engine.service.ts`, `ai.service.ts`, `openai-compatible.adapter.ts`, `review-orchestrator.service.ts`, Angular coverage UI & `partially_evaluated` badges; backend `tsc`/`eslint`/`nest build` + Jest `21/21` suites `43/43` tests, Angular `ng build` + Karma `3/3`, live Docker rebuild, and `HRMS PR #1` live check shifting from `91/100 approve_with_comments` to `73/100 needs_review` all verified)

---

## Milestone A2 — AI-Powered Change Understanding

### 1. Objective
Understand what the developer actually changed technically and functionally, independently of sparse or missing PR titles and descriptions.

### 2. Scope
- Add structured AI change-understanding analysis over diffs, changed files/symbols, commit messages, and PR metadata.
- Produce structured output containing:
  - Technical change summary
  - Inferred intent
  - Intent alignment (whether code changes match stated PR title/description)
  - Modified contracts (API routes, DTOs, schemas, authorization rules, component interfaces)
  - Important implementation changes
  - Risk hypotheses (targeted hypotheses for downstream reasoning)
  - Knowledge gaps (missing context needed for certainty)

### 3. Existing Components to Reuse
- `AiService`, `OpenAiCompatibleAdapter` (adding timeout/malformed-response hardening), `PrIntegrationService`, `ContextEngineService`, `DecisionEngineService.buildChangeSummary`.

### 4. Dependencies
- Milestone `A1`.

### 5. Expected Deliverables
- Structured `AiChangeUnderstanding` schema and prompt stage integrated into Decision Engine / Context handoff, persisted in `pr_reviews.change_summary`.

### 6. Acceptance Criteria
- On `HRMS PR #1` (whose description is simply `"Making Resgination Dynamic"`), the engine produces an accurate technical explanation covering backend controller/DTO/mapper/EF Core updates, frontend API/UI integration, modified role/DTO contracts, and key risk hypotheses rather than repeating the PR title.

### 7. Verification Strategy
- Mocked structured-AI unit/integration tests verifying schema validation and sparse-metadata synthesis + live configured LLM check on `HRMS PR #1`.

### 8. Status
`Verified` (`ChangeUnderstandingService`, `AiChangeUnderstanding` types & persistence in `pr_reviews.change_summary`, `ContextEngineService` PR diff/symbol metadata enrichment, `OpenAiCompatibleAdapter` JSON response mode & `429` handling, `.env` Gemini wiring, Angular Change Summary card; backend `tsc`/`eslint`/`nest build` + Jest `21/21` suites `45/45` tests, Angular `3/3`, and live Google Gemini `gemini-3.5-flash-lite` review on `HRMS PR #1` returning `status: completed`, `aiUsed: true`, structured `technicalSummary`/`inferredIntent`/`modifiedContracts`/`riskHypotheses`/`knowledgeGaps`, `2` grounded AI findings, and `87/100 needs_review` all verified)

---

## Milestone A3 — High-Signal Context Assembly

### 1. Objective
Deliver targeted source code, surrounding contracts, and precise impact relationships to AI reasoning without flooding context budgets or generating identifier-collision noise.

### 2. Scope
- Hunk-centered code retrieval around modified diff lines rather than arbitrary `8,000`/`1,500`-character file-start truncation.
- Method, class, and component-level enclosing symbol bodies.
- Relevant caller and callee call-site excerpts.
- Cross-layer API/DTO contract relationship discovery (e.g., matching HTTP routes and payload models between backend controllers and frontend API clients).
- Improved test discovery via symbol/reference/import inspection rather than filename substrings alone.
- Multi-batch AI context processing consuming `ContextBatchingService` checkpoints and `RolloverState` for large PRs.
- Improved Impact Analysis precision to avoid false high-impact inflation from generic identifier collisions (e.g., matching `Status` across unrelated modules without resolved target/import links).

### 3. Existing Components to Reuse
- `ContextEngineService`, `ContextBatchingService`, `context-budget.ts`, `RepositoryKnowledgeService`, `RipgrepSearchService`, `ImpactAnalysisService`, `TreeSitterAnalyzer` / `RoslynAnalyzer`.

### 4. Dependencies
- Milestone `A2`.

### 5. Expected Deliverables
- Enclosing-symbol & call-site context slicer, cross-layer contract matcher, filtered impact scoring, and multi-batch rollover consumer.

### 6. Acceptance Criteria
- On `HRMS PR #1`, the assembled context retrieves the relevant `ResignationsController`, `ResignationDto`, `ResignationMapper`, `ResignationRepository`, `resignationApi.ts`, and `Resignation*` callers/tests without flooding impact or context with unrelated `Status` identifier matches.
- Large multi-batch PR fixtures process across `RolloverState` batches without silently dropping later changed files from reasoning.

### 7. Verification Strategy
- `context-engine.integration.spec.ts` multi-batch & hunk-slicing tests, `impact-analysis` precision tests, and live `HRMS PR #1` inspection.

### 8. Status
`Verified` (`context-slicer.ts` hunk-centered & call-site line windows, cross-layer route/DTO `contract` extraction & `ripgrep` lookup, `file_context_v2` 64KB cache, proportional multi-batch seeding & `partitionBundleByBatches` rollover consumption in `ChangeUnderstandingService` + `DecisionEngineService`, symbol/import test discovery, `isCallerLinkedToChangedFiles` generic-identifier collision filtering in `impact-ranker.ts` + `ImpactAnalysisService`, and `JobsRepository` clock-skew retry fix; backend `tsc`/`eslint`/`nest build` + Jest `21/21` suites `48/48` tests, live Docker rebuild, and `HRMS PR #1` impact dropping from `27` noisy files to `10` verified Resignation/StatusChip/App files with `0` dropped context items (`19,860/24,000` tokens) all verified)

---

## Milestone A4 — Deep Behavioral Reasoning & Suggested Fixes

### 1. Objective
Replace the single catch-all AI prompt with focused, hypothesis-driven behavioral analysis and actionable developer remediation guidance.

### 2. Scope
- Dedicated reasoning passes (consuming `AiChangeUnderstanding`, high-signal context, `ImpactAnalysisReport`, and repository `FeedbackLearningService` history) covering:
  - Logic and edge cases (nullability, ordering, state transitions, error handling)
  - Caller and contract compatibility (DTO/UI mismatches, signature changes)
  - Security and authorization (role changes, permission expansion, auth boundaries)
  - Data integrity (ORM tracking/queries, filtering, concurrency)
  - Test confidence (concrete missing test scenarios tied to modified branches)
  - Potential behavioral regressions across affected dependents
- Extend `ReviewFinding` with actionable `suggestedFix` and reviewer verification questions.

### 3. Existing Components to Reuse
- `DecisionEngineService`, `AiService`, `ImpactAnalysisReport`, `FeedbackLearningService`.

### 4. Dependencies
- Milestones `A2`, `A3`.

### 5. Expected Deliverables
- Multi-focus behavioral reasoning pipeline, semantic finding consolidation/deduplication, and `suggestedFix` + verification question fields on findings.

### 6. Acceptance Criteria
- On `HRMS PR #1`, the engine investigates the `[Authorize(Roles = "Hr")]` → `"HR,Admin"` role/casing change and the `GetByEmployeeIdAsync` `OrderByDescending(CreatedAt).FirstOrDefaultAsync()` latest-resignation selection change, explaining the behavioral risk, uncertainty (when auth claims/specs are absent), and concrete verification steps or fixes.

### 7. Verification Strategy
- Defect-fixture integration tests (authorization regression, contract break, null edge case) + live LLM review of `HRMS PR #1`.

### 8. Status
`Verified` (`2026-12-27`) — Implemented `BehavioralReasoningService` (`impl_security_data` + `caller_contract_tests` passes consuming `AiChangeUnderstanding`, high-signal context batches, `ImpactAnalysisReport`, and `FeedbackLearningService` notes), extended `ReviewFinding` with `focusArea`, `suggestedFix`, and `verificationQuestion`, added semantic overlap deduplication (`semanticDeduplicateFindings`), and rendered suggestions/verification questions in the Angular UI. Verified via backend Jest (`21/21` suites, `50 passed`), Angular build & Karma (`3/3`), and live Docker Gemini `HRMS PR #1` review returning 5 multi-focus findings including role authorization scope and `ResignationRepository` ordering/eager-load findings.

---

## Milestone A5 — Evidence Verification & Confidence Calibration

### 1. Objective
Deterministically verify every AI-generated finding against actual repository source code before findings enter scoring or the review report.

### 2. Scope
- File existence verification at `headCommitSha` (or `baseCommitSha` for deletions).
- Line-range bounds validation.
- Source snippet / code-pattern matching against exact repository file contents.
- Symbol existence verification against `RepositoryKnowledgeService` / AST symbols.
- Deterministic evidence confidence calibration (downgrading or rejecting findings with invalid lines, missing snippets, or unverified claims).
- Enable verified, indisputable critical AI findings (whose evidence passes strict source verification) to participate appropriately in blocker decisions without weakening anti-hallucination guarantees.

### 3. Existing Components to Reuse
- `GitService.readFileAtRevision`, `KnowledgeRepository`, `DecisionEngineService`, `redactSecrets`.

### 4. Dependencies
- Milestone `A4`.

### 5. Expected Deliverables
- `FindingEvidenceVerifier` module + calibration metrics/auditability for rejected or downgraded AI candidates.

### 6. Acceptance Criteria
- Adversarial negative tests prove fabricated line numbers, mismatched code snippets, and nonexistent symbol claims are rejected or downgraded and **never** appear as verified findings in `pr_reviews`.

### 7. Verification Strategy
- Adversarial mocked-AI verification test suite + full backend Jest suite.

### 8. Status
`Verified` (`2026-12-27`) — Implemented `FindingEvidenceVerifier` (`finding-evidence-verifier.service.ts`) verifying file existence via `GitService.readFileAtRevision` (`headCommitSha` with `baseCommitSha` fallback for deletions), line-range bounds, whitespace-normalized code snippets (`redactSecrets`), and AST/Roslyn symbol existence (`RepositoryKnowledgeService.findSymbolsInFile`) before findings enter `scoreDecisionEvaluation` or `pr_reviews`; added `evidenceCalibration` metrics + `evidenceVerification` UI badges and strict promotion of verified high-confidence `critical` AI findings to `confirmed_finding`. Verified with adversarial negative unit tests (`decision-engine.spec.ts`), adversarial integration persistence tests (`decision-engine.integration.spec.ts`), full backend Jest suite (`21/21` suites, `51 passed`), Angular build & Karma (`3/3`), and live Docker Gemini `HRMS PR #1` review (`3/3` AI findings verified with `fileExists`, `lineRangeValid`, `snippetMatched`, `symbolVerified`).

---

## Milestone A6 — Reviewer Experience & Asynchronous Workflow

### 1. Objective
Upgrade the Angular UI and review execution path so reviewers experience a responsive, asynchronous, intelligence-first review workflow.

### 2. Scope
- Switch UI review triggers (`Run Review` / `Re-run`) from blocking synchronous HTTP calls to asynchronous durable worker job execution (`POST /reviews/enqueue` + `GET /reviews/jobs/:jobId` polling with status indicators).
- Present the semantic change summary and technical walkthrough prominently.
- Visually separate verified (`evaluated`), `partially_evaluated`, and `not_evaluated` dimensions with coverage explanations.
- Upgrade Impact Visualization to explain behavioral risk exposure rather than raw graph distance numbers.
- Render grounded findings with inline code snippets, `suggestedFix` blocks, and reviewer verification questions.
- Surface review limitations and recommendation rationale clearly alongside `accept`/`reject`/`correct` feedback controls.

### 3. Existing Components to Reuse
- `PrReviewApiService`, `RepositoryDashboardComponent`, `PrReviewDashboardComponent`, `/reviews/enqueue/:prRevisionId`, `/reviews/jobs/:jobId`.

### 4. Dependencies
- Milestones `A1`–`A5`.

### 5. Expected Deliverables
- Non-blocking async job-driven Angular review flow and redesigned decision-focused assessment dashboard.

### 6. Acceptance Criteria
- Triggering a review on a multi-hundred-file repo (`HRMS`) never hits HTTP gateway timeouts; the UI clearly communicates what changed, why it matters, what was verified vs unverified, exact grounded findings with suggested fixes, and why the recommendation was chosen.

### 7. Verification Strategy
- Angular Karma/Jasmine tests + live Docker end-to-end browser verification against `HRMS PR #1`.

### 8. Status
`Testing` (`2026-12-27`) — Implemented async job triggers (`POST /reviews/enqueue/:prRevisionId` + `GET /reviews/jobs/:jobId` polling via `PrReviewApiService.watchReviewJob` in `RepositoryDashboardComponent` and `PrReviewDashboardComponent`), Recommendation Rationale summary, Semantic Change Summary & Review Walkthrough, separated Verified / Partially Verified / Unverified dimension sections, risk-explained impact exposure lanes, and rejected AI candidate auditability. Verified via Angular `ng build`, Karma `ChromeHeadless` (`3/3`), live Docker frontend serving (`main-YYA7PAQI.js`), and live Docker async `HRMS PR #1` job execution (`63788e22-952d-4f17-941b-5fadff074b2c`, `queued -> running -> completed`, `recommendation: needs_review`, `score: 81`). Live Chrome DevTools inspection is pending host remote debugging (`chrome://inspect/#remote-debugging`) or manual UI confirmation at `http://localhost:4200`.

---

## Post-A6 Stabilization Track (`S1`–`S6`)

Following the `2026-12-27` **Post-A6 System and Product Acceptance Audit** (`docs/POST_A6_SYSTEM_PRODUCT_ACCEPTANCE_AUDIT.md`, commit `dd2b38d`), milestones `A1`–`A6` demonstrated a working AI-assisted engineering pipeline (`A2` and `A5` verified; `A1`, `A3`, `A4`, and `A6` partially verified), but exposed correctness, coverage, scoring, context-freshness, and security-default gaps that prevent the system from being trusted as a standalone PR decision engine. Stabilization milestones `S1`–`S6` resolve those gaps without reopening or rewriting `A1`–`A6` historical records.

| ID | Track | Focus | Dependencies | Status |
|---|---|---|---|---|
| **S1** | Decision Integrity | Honest coverage, scoring, and approval decisions | Post-A6 Audit (`A1`–`A6`) | `Partially Verified` (`2026-12-27`, Scoring Integrity corrective updates implemented; pending final acceptance sign-off under live AI) |
| **S2** | Feedback and Context Correctness | Feedback isolation, deduplication, cache freshness, commit-pinned context | S1 | `Ready` (`Not Started`) |
| **S3** | Behavioral Reasoning Reliability | Structured risk-hypothesis resolution and reasoning consistency | S2 | `Not Started` |
| **S4** | Security and Integration Readiness | Authentication, repository boundaries, webhook security, tenant isolation | S1 | `Not Started` |
| **S5** | Reviewer Experience Acceptance | End-to-end UX verification, PR metadata, diff viewer, score presentation | S1–S3 | `Not Started` |
| **S6** | Verification Infrastructure | Actual build/test execution or CI evidence ingestion, Docker Roslyn, larger repository benchmarks | S1–S5 | `Not Started` |

---

## Milestone S1 — Decision Integrity

### 1. Objective
Ensure evaluation coverage flags, dimension scores, evidence categories, and approval gates accurately reflect what was actually analyzed and verified—eliminating misleading `100/100` / `80/100` unverified scores, collapsed AI coverage signals, and zero-test approval paths before proceeding to `S2`–`S6`.

### 2. Implementation Precondition
Before deciding exact code changes, inspect the existing runtime implementation in `decision-engine.service.ts`, `scoring-model.ts`, `decision-engine.types.ts`, `deterministic-evaluator.ts`, and `pr-review-dashboard.component.ts/.html` so fixes fit the actual module structure cleanly without breaking existing `A1`–`A6` capabilities.

### 3. Scope

#### S1.1 — Separate AI Coverage
Currently, `aiUsed` (`understandingRes.aiUsed || findingsRes.aiUsed`) merges Change Understanding AI and Behavioral Reasoning AI into a single signal. The engine must independently represent:
- Change understanding / summary coverage.
- Behavioral reasoning coverage.
- Evidence verification coverage.
- Deterministic analysis coverage.
- Execution verification coverage, where available.

A successful summary-generation call must never imply that behavioral reasoning succeeded or ran.

#### S1.2 — Honest Evaluation Dimensions
- `logic_behavior` must **not** receive `100/100` `evaluated` merely because an AI summary exists.
- `test_confidence` must **not** receive a positive score (`80/100`) when no test execution or acceptable test evidence exists.
- An unevaluated dimension must remain explicitly `not_evaluated` (or an explicit unverified state), never mislabeled `evaluated`.
- Missing evidence must not be interpreted as successful verification.
- Preserve the clear distinction between a negative result (failing check/defect), an unavailable result (check infrastructure not present or failed), and a dimension that was never evaluated.

#### S1.3 — Approval Gate Integrity
Currently, `sufficientForApproval` can accept `aiReasoning && (build || typecheck || test)` without requiring test evidence. Establish an explicit approval policy that:
- Prevents `approve` or `approve_with_comments` when required verification evidence is missing.
- Never lets AI summaries substitute for behavioral reasoning or execution evidence.
- Never lets an aggregate score override a critical confirmed blocker.
- Distinguishes unavailable test infrastructure from successfully executed tests.
- Leaves clean room for trustworthy CI-provided test evidence (while avoiding the false assumption that every repository has a test suite—policy details remain tracked in `docs/04_DISCOVERY/OPEN_QUESTIONS.md`).

#### S1.4 — Independent Evidence Categories
Represent and respect three non-substitutable evidence categories:
1. **Static evidence:** Source structure, symbols, references, deterministic checks, and code-level observations.
2. **Execution evidence:** Build, typecheck, lint, test results, or trustworthy CI-provided results.
3. **Reasoning evidence:** AI-assisted behavioral analysis, risk hypotheses, and explanations grounded in source evidence.

One category must never substitute for another (e.g., a clean build does not prove behavioral correctness; passing tests do not prove every line is right; an AI explanation does not confirm a runtime defect; an unexecuted test suite is not a passing test suite).

#### S1.5 — Score and Recommendation Relationship
- Recommendation and verification coverage must serve as the primary decision communication.
- The numeric score must remain **secondary**.
- A high numeric score must not visually or logically imply approval when required evidence is missing.
- Critical confirmed blockers must independently constrain the final recommendation.

### 4. Dependencies
- Existing `A1`–`A6` codebase and `2026-12-27` Post-A6 audit baseline (`dd2b38d`).

### 5. Expected Deliverables
- Separated coverage flags (`summary` vs `behavioral reasoning` vs `evidence verification` vs `deterministic` vs `execution`) in Decision Engine types, scoring, persistence, and UI.
- Corrected dimension scoring (`logic_behavior`, `test_confidence`) and hardened approval-gate rules in `scoring-model.ts` without inventing ungrounded ad-hoc weights.
- Updated Decision Engine unit/integration suites and live `HRMS PR #1` regression verification.

### 6. Acceptance Criteria
1. Summary AI success cannot increase behavioral reasoning coverage.
2. No execution-based verification dimension receives a positive verified score without corresponding execution evidence.
3. Unevaluated dimensions remain explicitly unevaluated.
4. Missing test evidence cannot be represented as passing test evidence.
5. AI + build evidence alone cannot bypass the defined approval policy.
6. Critical confirmed blockers cannot be overridden by an aggregate score.
7. AI failure does not erase valid deterministic findings.
8. Existing review functionality and previously accepted `A1`–`A6` behavior must not regress.
9. The `HRMS` benchmark PR (`PR #1`, `9cf971834d`) must be rerun and compared against the `2026-12-27` audit baseline (`81/100 needs_review`).
10. Automated tests must cover scoring, coverage calculation, approval decisions, and failure/fallback behavior.

### 7. Verification Strategy
- Targeted Jest unit/integration tests covering independent AI coverage splitting, `logic_behavior`/`test_confidence` non-inflation, approval-gate edge cases, critical blocker override, and partial AI fallback; plus full backend/frontend test suites and live `HRMS PR #1` before/after comparison.

### 8. Status
`Partially Verified` (`2026-12-27`, following S1 Acceptance Hardening, Score Semantics Correction, and S1 Scoring Integrity Corrective Implementation) — Separated `aiChangeSummary`, `aiBehavioralReasoning` (`aiReasoning`), `aiEvidenceVerification`, `deterministicAnalysis`, `executionVerification`, and `evidenceCategories` (`static`, `execution`, `reasoning`) in `EvaluationCoverage` (`decision-engine.types.ts`, `decision-engine.service.ts`, `scoring-model.ts`); removed `100/100` `logic_behavior`, `80/100` `test_confidence`, and unexecuted `technical_correctness`/`code_quality` numeric scores (`score: null` without execution checks); introduced 8 explicit `testSuiteState` / `testExecutionState` combinations (`tests_identified`, `no_test_suite_positively_identified`, `no_test_suite_confirmed`, `passed`, `failed`, `not_executed`, `not_attempted`, `infrastructure_unavailable`, `trusted_ci_passed`, `trusted_ci_failed`) so missing tests in context never claim repository absence; required passing `test` execution (`passed` or `trusted_ci_passed`) in `sufficientForApproval` so `AI + build` without tests cannot bypass `needs_review`; enforced confirmed `critical` blocker precedence (`request_changes`) at scores `99`, `86`, and `40` while routing unresolved `critical` and `high` `potential_concern` findings to `needs_review`; added migration `010_nullable_unscored_reviews.sql` and `ScoreSummary.scoreStatus` (`'scored' | 'not_scored'`) with candidate `MINIMUM_SCORE_WEIGHT_THRESHOLD = 0.45`; and added deterministic AI dimension normalization (`resolveCanonicalAiDimension` / `normalizeAiFindingDimension`) plus `business_compliance` actionable-concern rationale accuracy. Automated verification passed cleanly after the latest edits; full live behavioral-AI rerun (`Gemini` HTTP `503` on `ai_reasoning` during benchmark rerun) and interactive Chrome click-through remain environment-dependent open items keeping S1 at `Partially Verified` until final acceptance sign-off.

#### S1 Acceptance Criterion Classification (`2026-12-27`)
1. Summary AI coverage isolated from behavioral reasoning coverage: `Tested and Verified` (Jest + live `job b7b8c5d3`: `aiChangeSummary: true`, `aiBehavioralReasoning: false`).
2. No execution-based dimension receives a positive verified score without execution evidence: `Tested and Verified` (Jest + live `job b7b8c5d3`).
3. Unevaluated dimensions remain explicitly unevaluated (`null` score, no zero fill): `Tested and Verified` (Jest + live `job b7b8c5d3`).
4. Missing test evidence & test-suite existence states distinct from confirmed absence or passing execution: `Tested and Verified` (Jest across all 8 states; repo-wide absence scanner `no_test_suite_confirmed` hook exists in data model, automatic repo scan `Deferred` to `S6`).
5. `AI + build` without test evidence cannot bypass approval gate (`needs_review`): `Tested and Verified` (Jest).
6. Critical confirmed blockers override aggregate scores (`99`, `86`, `40` -> `request_changes`); unresolved `critical`/`high` concerns route to `needs_review` (including on `null` dimensions): `Tested and Verified` (Jest).
7. AI failure preserves deterministic findings (`status: partial`, graceful degradation): `Tested and Verified` (Jest + live `job b7b8c5d3` under Gemini `503`).
8. No regression in existing `A1`–`A6` behavior or frontend/backend suites: `Tested and Verified` (`21/21` Jest suites, `61/61` tests; `5/5` Karma specs).
9. Live `HRMS PR #1` benchmark rerun compared against audit baseline (`81/100 needs_review`): `Partially Verified` (`job b7b8c5d3`: `score: null / Not scored`, `scoreStatus: 'not_scored'`, `evaluatedWeightRatio: 0.1`, `change_risk: 40/100`, `recommendation: needs_review`, `aiChangeSummary: true`; behavioral AI degraded gracefully on Gemini HTTP `503`).
10. Automated tests cover scoring, coverage, approval decisions, blocker precedence, test states, dimension-routing stability, `0.44`/`0.45` boundary, and AI failure fallback: `Tested and Verified`; live external CI webhook ingestion & automated target-repo runner remain `Partially Verified` at model boundary (`source: 'trusted_ci'` schema ready; ingestion `Deferred` to `S6`).

#### S1 Score Semantics & Scoring Integrity Corrective Implementation (`2026-12-27`)
- Following investigation of the pre-S1 (`81`–`88`) vs. S1 (`40/100`) `HRMS PR #1` score shift, confirmed that `40/100` represented `change_risk` alone (`10%` rubric weight) after `90%` of unexecuted dimensions became `null`.
- Added migration `010_nullable_unscored_reviews.sql` (`pr_reviews.score` nullable) and `ScoreSummary.scoreStatus` (`'scored' | 'not_scored'`) with initial candidate `MINIMUM_SCORE_WEIGHT_THRESHOLD = 0.45` plus `executionVerification === true`; reviews below threshold withhold aggregate `score: null` (`Not scored`) while keeping `change_risk` (`40/100`), findings, `recommendation` gates, and historical integer rows (`81`, etc.) cleanly intact and distinguishable.
- Added `resolveCanonicalAiDimension` & `normalizeAiFindingDimension` in `scoring-model.ts` (enforced across `BehavioralReasoningService`, `DecisionEngineService` post-verification, and `scoreDecisionEvaluation`) so identical AI findings/evidence cannot shift aggregate scores (`>= 45%` weight) or evade scoring inside non-`rich` `business_compliance`, and fixed `business_compliance` non-`rich` rationale to report flagged actionable concern count (`actionableCount > 0`) rather than implying zero concerns.
- Verified with backend `tsc --noEmit`, `eslint`, `nest build`, full Jest (`21/21` suites, `61/61` tests including exact `0.44`/`0.45` boundary, `score: null` + `approve`, `null`-dimension unresolved critical, PostgreSQL `DecisionEngineService.evaluatePrRevision`, dimension-routing consistency, and `business_compliance` rationale specs), Angular `ng build` + Karma (`5/5` including `RepositoryDashboardComponent` `'Not scored'` vs historical `'81/100'` list badges), Docker rebuild (`/health/ready` `ok`, `pr_reviews.score` `is_nullable: YES`), and live Docker `HRMS PR #1` rerun (`job b7b8c5d3`: `score: null / Not scored`, `scoreStatus: 'not_scored'`, `evaluatedWeightRatio: 0.1`, `change_risk: 40/100`, `recommendation: needs_review`, graceful fallback under Gemini HTTP `503`).

---

## Planned Stabilization Milestones (`S2`–`S6` Detailed Definitions)

---

### Milestone S2 — Feedback and Context Correctness (`Verified` `2026-12-27`)

#### 1. Objective
Ensure reviewer feedback rules and repository context retrieval cannot silently corrupt or contaminate PR review results across reruns or repositories.

#### 2. Scope
- **AI feedback `ruleKey` isolation (`P0-1`):** Scope feedback rule keys to the relevant reasoning pass, focus area, and finding type/category where appropriate so rejecting one finding does not suppress unrelated AI findings repository-wide.
- **Cross-source finding deduplication:** Deduplicate deterministic findings and AI-reasoned findings describing the same underlying issue (e.g., AI missing-test findings vs. `det-tests-missing`) while preserving genuinely distinct findings even when they reference the same file.
- **Explicit re-run context freshness (`P1-3`):** Prevent review reruns from silently reusing stale `pr_context_sessions` data; introduce explicit recomputation controls (`forceRecompute`) while preserving valid commit-based cache reuse.
- **Commit-pinned contract search (`P1-4`):** Derive contract and cross-layer search context strictly from the exact reviewed commit (`headCommitSha`), eliminating fallback reads against uncommitted local working-tree files.

#### 3. Dependencies
- `S1 — Decision Integrity` (`Verified`).

#### 4. Acceptance Evidence
- Unit/integration tests verifying AI feedback rule-key isolation across focus areas and finding categories.
- Duplicate-finding regression tests confirming overlapping deterministic + AI findings consolidate without suppressing distinct issues in the same file.
- Rerun context freshness tests proving explicit recompute refreshes stale session context without breaking commit cache hits.
- Tests proving reviewed contract context matches the requested `headCommitSha` commit even when the local working tree differs.

#### 5. Status
`Verified` (`2026-12-27`) — Implemented S2 guarantees plus S2 Acceptance Audit corrections (scoped `ai:<passName>:<focusArea>:<category>` feedback `ruleKey`, exclusion of legacy `'ai'` rows from `noisyRules` & `applyCalibrations`, semantic root-cause deduplication via `areSemanticallyOverlapping` + shared `MISSING_TEST_PATTERN`, `retry_count = 0` reset in `resetSessionForRecompute`, explicit/automatic session freshness invalidation preserving Layer 2 blob cache, and commit-pinned `GitService.searchTextAtRevision`). Verified with `tsc --noEmit`, `eslint`, `nest build`, full Jest (`21/21` suites, `59/59` tests including PostgreSQL integration tests), Angular `ng build` + Karma (`3/3`), live Docker `HRMS` search (`81` matches at `9cf971834d`), and clean live `HRMS PR #1` reruns where Pass B (`caller_contract_tests`) succeeded with `partialFailures: []` and zero missing-test duplication (`job a8450342`, `job 71aca842`).

---

### Milestone S3 — Behavioral Reasoning Reliability (`Verified` `2026-12-27`)

#### 1. Objective
Make AI behavioral reasoning systematic, risk-traceable, and repeatable across reasoning passes and context rollover windows without introducing ungrounded graph/reasoning infrastructure.

#### 2. Scope
- **Explicit risk-hypothesis resolution (`P1-5`):** Track every `AiChangeUnderstanding.riskHypotheses` item to an explicit resolution state: `Confirmed`, `Rejected with evidence`, `Uncertain`, or `Not evaluated`.
- **Traceable linkage:** Link each resolved hypothesis to changed symbols, impacted files/symbols, inspected source evidence, and resulting findings or verification questions.
- **Multi-pass / rollover continuity:** Ensure valid findings and unresolved hypotheses are preserved cleanly across reasoning passes and context rollover boundaries.
- **Variance reduction:** Reduce repeated-run omission variance via structured hypothesis checklists without pretending LLM output is strictly deterministic.
- **Confidence vs. severity separation:** Preserve clean separation between reasoning certainty and defect severity.

#### 3. Dependencies
- `S2 — Feedback and Context Correctness`.

#### 4. Acceptance Evidence
- Structured risk-resolution unit/integration tests covering all four resolution states.
- Missing-hypothesis-resolution regression tests verifying unaddressed hypotheses surface explicitly as `Not evaluated` or `Uncertain`.
- Repeated-run stability comparison on `HRMS PR #1` evaluating consistency of risk-hypothesis coverage.
- Evidence traceability checks from hypothesis -> context slice -> finding/question.

#### 5. Status
`Verified` (`2026-12-27`) — Implemented structured `RiskHypothesisResolution` tracking (`decision-engine.types.ts`, `change-understanding.service.ts`, `behavioral-reasoning.service.ts`, `decision-engine.service.ts`, Angular `pr-review-dashboard` & `api.models.ts`):
- Assigns every `AiChangeUnderstanding.riskHypotheses` item an explicit resolution state (`confirmed`, `rejected_with_evidence`, `uncertain`, `not_evaluated`) alongside independent `confidence` (`high` | `medium` | `low`), `changedSymbols`, `impactedSymbols`, `impactedFiles`, verified `evidenceReferences`, `resultingFindingIds`, and `verificationQuestions`.
- Passes numbered `[RH-k]` hypothesis checklists and prior window finding/resolution continuity recaps across multi-batch rollover windows (`partitionBundleByBatches`) at `temperature: 0`, preserving earlier findings and downgrading ungrounded `confirmed`/`rejected_with_evidence` claims to `uncertain` while flagging omitted hypotheses explicitly as `not_evaluated`.
- Verified via `tsc --noEmit`, `eslint`, `nest build`, full Jest (`21/21` suites, `59/59` tests including multi-window rollover, all 4 hypothesis states, omitted hypothesis fallback, nonexistent-file downgrade, and repeated-run equality), Angular `ng build` + Karma (`3/3`), and two repeated live `HRMS PR #1` Docker runs (`job a8450342` `completed` & `job 71aca842` `completed`, both `needs_review` with `RH-1` anchored to `ResignationsController.cs:74,77`, verified snippets, linked `resultingFindingIds`, and `partialFailures: []`).

---

### Milestone S4 — Security and Integration Readiness (`Ready`, `Not Started`)

#### 1. Objective
Harden runtime authentication, repository boundaries, webhook ingestion, CORS, and secret protections so the PR Review Engine is safe to expose outside trusted local development.

#### 2. Scope
- **Secure authentication defaults (`P0-2`):** Enable API authentication (`SECURITY_AUTH_REQUIRED`) cleanly through secure configuration and wire the Angular client for authenticated requests.
- **Repository allowlist enforcement (`P0-2`):** Strictly enforce `ALLOWED_REPO_ROOTS` and reject unsafe path traversal or unapproved filesystem targets.
- **Webhook signature verification (`P0-2`):** Require valid `GITHUB_WEBHOOK_SECRET` signatures for external webhook ingestion endpoints.
- **Tenant & repository boundary isolation (`P3-2`):** Enforce tenant/project-scoped matching on webhook ingestion, review history, and repository API queries.
- **CORS & secret hygiene:** Lock down CORS origins and verify token/prompt redaction (`redactSecrets`) across persisted payloads and logs.

#### 3. Dependencies
- `Phase 11` security baseline and `S1`–`S3`.

#### 4. Acceptance Evidence
- Auth bypass negative tests confirming unauthenticated requests are rejected when auth is enabled.
- Path traversal and outside-allowlist rejection tests for repository registration/scanning.
- Invalid/missing webhook signature rejection tests (`401`/`403`).
- Cross-tenant / cross-repository isolation integration tests.

#### 5. Status
`Ready`, `Not Started` (`S3` prerequisite verified).

---

### Milestone S5 — Reviewer Experience Acceptance (`Not Started`)

#### 1. Objective
Verify the Angular reviewer UI end-to-end under real browser execution and ensure reviewers have PR metadata, diff hunks, secondary score framing, and optional requirement inputs without relying on raw statistics.

#### 2. Scope
- **Live Chrome E2E verification (`P2-1`):** Execute interactive Chrome DevTools / browser acceptance walkthrough covering repository registration, indexing, PR ingestion, async review queuing/polling, findings inspection, feedback submission, and error states.
- **PR metadata visibility:** Display PR title, author, source/target branches, and commit SHA clearly in review detail views.
- **Inline diff & hunk evidence (`P2-2`):** Render unified diff / hunk snippets alongside findings and walkthrough evidence.
- **Visual hierarchy calibration (`P2-2`):** Keep unverified/capped numeric scores visually subordinate to primary recommendation, verification coverage, and blockers.
- **Optional requirement / spec input (`P2-3`):** Allow reviewers to attach work-item or specification criteria cleanly so `business_compliance` and `rich` context quality can become genuinely verifiable when provided.

#### 3. Dependencies
- `S1`–`S4`.

#### 4. Acceptance Evidence
- Recorded live Chrome E2E walkthrough results covering full happy-path and error states.
- Updated Angular component unit/Karma specs verifying PR metadata, hunk rendering, secondary score styling, and optional spec input.
- Manual acceptance evaluation against `HRMS PR #1`.

#### 5. Status
`Not Started`.

---

### Milestone S6 — Verification Infrastructure (`Not Started`)

#### 1. Objective
Replace absent execution evidence with isolated, authentic build/test verification (or signed CI ingestion), Docker-ready Roslyn C# semantic analysis, and benchmarked large-PR scalability bridging into `Phase 12` & `Phase 13`.

#### 2. Scope
- **Execution verification & trusted CI ingestion (`P1-1`):** Support executing target-repository `build`, `typecheck`, `lint`, and `test` checks where supported **or** ingesting trustworthy signed CI check-run evidence.
- **Strict execution sandboxing:** Local/container command execution must run **only** explicitly configured or allowlisted verification commands inside isolated execution boundaries with strict timeouts, memory/CPU resource limits, and non-root sandboxed worker execution — never running arbitrary untrusted repository scripts inside the main API container.
- **Docker Roslyn packaging (`P1-2`):** Package `.NET 8` + `RoslynAnalyzer.dll` cleanly for containerized worker execution so C# semantic symbols match local capabilities.
- **Adapter resilience & large-PR benchmarks (`P3-1`):** Add bounded retry/backoff for external AI and GitHub calls and benchmark large repositories / `400+`-file PR workflows (bridging directly into `Phase 12`).

#### 3. Dependencies
- `S1`–`S5` (especially `S4` security boundary readiness before any target-repo command execution).

#### 4. Acceptance Evidence
- Isolated build/test execution tests (enforcing command allowlists, timeouts, and non-root boundaries) and signed CI evidence ingestion tests.
- Docker worker runtime verification executing Roslyn C# symbol analysis on `HRMS`.
- Large-PR (`400+` files / batching & rollover) benchmark report documenting latency, memory, and retry resilience.

#### 5. Status
`Not Started`.
