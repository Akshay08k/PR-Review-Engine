# PR Review Engine — Product Alignment Roadmap

> Single source of truth for the Product-Alignment Track (Milestones `A1`–`A6`) addressing the intelligence, reasoning, verification, and epistemic-honesty gaps identified in `docs/PRODUCT_REALITY_REVIEW.md`.
>
> **Relationship to `docs/DEVELOPMENT_ROADMAP.md`:** Phases 0–13 in `docs/DEVELOPMENT_ROADMAP.md` remain intact as the historical record of foundational technical implementation. Product readiness is governed by demonstrated review intelligence under Milestones `A1`–`A6`, not merely completed infrastructure phases.

---

## Current Tracking Summary

- **Overall Current Track:** `Product-Alignment Track`
- **Next Active Milestone:** `A6 — Reviewer Experience & Asynchronous Workflow` (`Testing` — implemented and verified via Karma `3/3`, `ng build`, and live Docker async job execution; live Chrome UI inspection pending host browser connection)
- **Completed Alignment Milestones:** `A1` (`Verified` `2026-12-25`), `A2` (`Verified` `2026-12-27`), `A3` (`Verified` `2026-12-27`), `A4` (`Verified` `2026-12-27`), `A5` (`Verified` `2026-12-27`)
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
