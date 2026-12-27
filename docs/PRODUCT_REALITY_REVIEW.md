# Product Reality Review & Intelligence Gap Audit (`2026-12-25`)

> Historical audit record comparing the implemented PR Review Engine application (Phases 0–11 verified) against the original product vision documented in `docs/02_PRODUCT_DEFINITION/PROJECT_OVERVIEW.md` and `docs/02_PRODUCT_DEFINITION/PRODUCT_PRINCIPLES.md`.

---

## A. Original Product Vision

Per `docs/02_PRODUCT_DEFINITION/PROJECT_OVERVIEW.md` and `docs/02_PRODUCT_DEFINITION/PRODUCT_PRINCIPLES.md`, the PR Review Engine is intended to be an **evidence-based PR Review Decision Engine**, not a thin LLM diff-comment wrapper or a static diff viewer:

- **Evidence-based PR decisions:** Understand what changed in the context of the surrounding system, evaluate available evidence, identify potential defects and risks, and produce an explainable assessment.
- **Human reviewers remain accountable:** The system assists human reviewers rather than silently auto-approving or replacing human judgment.
- **AI complements deterministic analysis:** Deterministic tools establish machine-verifiable build, test, and static facts, while AI reasons contextually over diffs and retrieved repository structure.
- **Repository knowledge enables contextual reasoning:** Shared Repository Intelligence and the Context Engine discover callers, callees, contracts, tests, and history so reviews do not depend on isolated diffs alone.
- **Findings must be grounded in actual code:** Findings must cite exact files, lines, symbols, tests, or requirements and separate confirmed facts from potential concerns and unknowns.
- **Missing evidence must never be interpreted as correctness:** Absent requirements, missing tests, or unexecuted checks must be reported as evaluation limitations or `not_evaluated` / `not_verifiable` rather than treated as passing correctness.

---

## B. Current Application Reality

Across Phases 0–11 (`docs/DEVELOPMENT_ROADMAP.md`), the codebase provides a working modular `NestJS` + `PostgreSQL` + `Angular` technical foundation:

| Component | Current Reality | Implementation Status |
|---|---|---|
| **Repository Intelligence** | Git CLI repository registration/scanning (`RepositoryScannerService`), `Tree-sitter` WASM AST extraction (`tree-sitter.analyzer.ts`), optional `.NET 8` `RoslynAnalyzer` bridge (`dotnet`/DLL not packaged in Docker runner), `PostgreSQL` symbol/import/reference tables, `ripgrep` search, and incremental `content_hash` reuse. | Partially Implemented (syntax indexing works; cross-file C# semantic analysis inactive in Docker; import resolver handles only `.` JS/TS/Py paths) |
| **Git Diff & Changed-Symbol Mapping** | `GitService.diffRevisions` + `parseUnifiedDiff` extract file hunks and line ranges; `PrSymbolMapper` overlaps hunk line ranges with indexed symbols. | Implemented and Verified |
| **Context Assembly & Caching** | `ContextEngineService` builds commit-specific sessions (`pr_context_sessions`), reuses redacted `8,000`-char excerpts in `reusable_context_cache`, records 1-line `context_history` notes, performs 1-hop traversal + filename test matching, and generates `BatchCheckpoint` + `RolloverState`. | Partially Implemented (truncation-based slicing; metadata-only rollover; no hunk-body slicing or contract matching) |
| **Dependency-Based Impact Analysis** | `ImpactAnalysisService` runs symbol-name `findCallers` lookup and bounded depth-2 reverse-import BFS, scoring candidates by graph distance and evidence count (`impact-ranker.ts`). | Partially Implemented (measures structural/name proximity rather than behavioral risk) |
| **Deterministic Checks** | `deterministic-evaluator.ts` applies 5 added-line regexes (`SECRET_PATTERN`, `eval`/`Function`, empty `catch`, `console.log`, `TODO`/`FIXME`), a missing-test heuristic, and accepts external `deterministicChecks[]` supplied by callers (not executed by engine; UI passes `{}`). | Mocked / Placeholder for build/typecheck/lint/test execution; regex checks Implemented and Verified |
| **Optional AI Integration** | `OpenAiCompatibleAdapter` + `AiService` perform secret-redacted, Zod-validated `/chat/completions` calls when `AI_PROVIDER=openai_compatible` and `AI_API_KEY` are set (default `AI_PROVIDER=none`, omitted from Docker Compose). | Partially Implemented |
| **Decision Scoring & Recommendation** | `scoring-model.ts` scores 6 dimensions, applies deductions, preserves `business_compliance = not_evaluated` when non-rich context, enforces critical blocker override (`request_changes`), and maps weighted average to `approve` / `approve_with_comments` / `needs_review` / `request_changes`. | Partially Implemented (unevaluated correctness/logic/quality dimensions default to `100/100`) |
| **Feedback Learning** | `FeedbackLearningService` persists `accepted`/`rejected`/`corrected` finding actions, flags noisy non-critical `ruleKey`s, and suppresses/downgrades calibrated rules while protecting critical safety checks. | Implemented and Verified |
| **Angular Review Dashboard** | `RepositoryDashboardComponent` and `PrReviewDashboardComponent` display repos, PRs, scores, dimension tiles, findings, evidence snippets, impact lanes, and feedback buttons; frontend calls synchronous `POST /reviews/execute/:prRevisionId` rather than async worker queue. | Partially Implemented |
| **PostgreSQL Jobs & Persistence** | Advisory-locked SQL migrations (`001`–`009`), durable `FOR UPDATE SKIP LOCKED` `review_jobs` queue with stale-lock recovery (`requeueStaleJobs`), and multi-tenant SHA-256 token auth + `security_audit_logs` (`SecurityModule`). | Implemented and Verified |

---

## C. Critical Findings

1. **AI integration is disabled by default and architecturally narrow when enabled:** `env.schema.ts` defaults `AI_PROVIDER` to `'none'`, and `docker-compose.yml` configures no `AI_*` variables (`aiUsed: false` in live reviews). When enabled, `DecisionEngineService.runOptionalAiReasoning` (`app/backend/src/modules/decision-engine/decision-engine.service.ts`) makes a single catch-all prompt on `bundle.items.slice(0, 15)` truncated to `1,500` chars each, ignores `impactReport` and `changedSymbols`, lacks provider retry/timeout fallback, and forces every AI observation to `potential_concern`.
2. **No genuine semantic change understanding:** `DecisionEngineService.buildChangeSummary` copies raw PR metadata (`PR #<num>: <title>\n<description>`) into `changeSummary.prIntent` alongside numeric file/impact counters. No component synthesizes what changed technically or why.
3. **Optimistic `100/100` scoring for unevaluated dimensions:** `scoring-model.ts` (`scoreDecisionEvaluation`) initializes `technical_correctness` (`0.25`), `logic_behavior` (`0.20`), and `code_quality` (`0.15`) to `100` with `status: 'evaluated'` even when `deterministicChecks` is empty (`[]`) and `aiUsed` is `false`.
4. **Insufficient evidence does not constrain approval recommendations:** Because unevaluated dimensions default to `100`, an unverified PR without tests, builds, or AI review routinely crosses the `>= 80` threshold and receives `approve_with_comments`. Additionally, `ContextEngineService.assessContextQuality` can never return `'rich'` (always `'limited'` or `'minimal'`).
5. **Dependency relationships are confused with behavioral impact:** `ImpactAnalysisService` flags files via graph distance (`impact-ranker.ts`) and unvalidated symbol-name matching (`findCallers`), allowing common identifiers (such as `Status` in `HRMS`) to inflate high-impact file counts without assessing contract breakage.
6. **AI findings lack source-level evidence verification:** `runOptionalAiReasoning` validates only `knownFiles.has(f.filePath)` (`decision-engine.service.ts`), without checking line bounds, snippet text, or referenced symbols in `headCommitSha`.
7. **Deterministic build, typecheck, and test execution are not integrated into the review workflow:** `deterministicChecks[]` in `ReviewWorkflowController` (`review-workflow.controller.ts`) is caller-injected metadata (`{}` from UI), not executed by the backend against the PR commit.
8. **Context batching and rollover are not consumed by multi-batch AI reasoning:** `ContextBatchingService` produces checkpoints and `RolloverState`, but `DecisionEngineService` does not iterate across batches or carry structured rollover state through multi-window AI evaluation.
9. **Suggested fixes and actionable review comments are missing:** `ReviewFinding` (`decision-engine.types.ts`) contains `description` and `whyItMatters`, but has no suggested code fix, patch guidance, or targeted verification question.
10. **UI communicates technical statistics more effectively than review intelligence:** `PrReviewDashboardComponent` (`pr-review-dashboard.component.html`) emphasizes file counts, score circles, and distance lanes rather than a semantic change walkthrough, risk explanation, verified-vs-unverified clarity, or async job progress polling.

---

## D. Product Gap Matrix

Status vocabulary: `Implemented and Verified` | `Implemented but Not Verified` | `Partially Implemented` | `Mocked / Placeholder` | `Missing` | `Not Applicable`.

| Capability | Intended Behaviour | Current Implementation | Status | Evidence / File References | Gap |
|---|---|---|---|---|---|
| **Git diff & changed-file extraction** | Exact hunks, add/modify/delete/rename mapping per commit | `GitService.diffRevisions` + `parseUnifiedDiff` | Implemented and Verified | `app/backend/src/infrastructure/git/git.service.ts`, `diff-parser.ts` | Diff context limited to 3 unified lines. |
| **Changed-symbol mapping** | Map changed lines to AST/semantic symbols | `PrSymbolMapper` overlaps hunk line ranges with indexed symbols | Implemented and Verified | `app/backend/src/modules/pr-integration/pr-symbol-mapper.ts` | Generic symbol names cause noisy downstream lookups. |
| **Repository incremental indexing** | Multi-language AST + semantic symbols, imports, references | Tree-sitter WASM + PostgreSQL knowledge; Roslyn bridge unequipped in Docker | Partially Implemented | `tree-sitter.analyzer.ts`, `roslyn.analyzer.ts`, `knowledge.repository.ts`, `app/backend/Dockerfile` | No runtime C# semantic resolution in Docker; relative-import resolution misses C# `using` & aliases. |
| **3-layer Context Management** | Session, selective cache, history, batching, rollover | Commit session, `file_context_v1` cache, history summary, `RolloverState` metadata | Partially Implemented | `context-engine.service.ts`, `context-batching.service.ts`, `context-budget.ts` | Arbitrary `8,000`/`1,500` char slicing; no hunk bodies, contract pairing, or AI rollover consumption. |
| **Semantic change understanding & summary** | Understand intent, technical summary, contract shifts | Copies raw PR title + description into `prIntent` + counters | Missing | `decision-engine.service.ts` (`buildChangeSummary`) | No semantic diff synthesis. |
| **Behavioral impact analysis** | Distinguish breaking behavioral impact from proximity | `findCallers` name match + depth-2 reverse-import BFS | Partially Implemented | `impact-analysis.service.ts`, `impact-ranker.ts` | Inflates counts on generic symbol names; no runtime contract risk assessment. |
| **Deterministic build/test execution** | Execute repo build, typecheck, lint, tests | Accepts external `deterministicChecks[]` in API payload | Mocked / Placeholder | `review-workflow.controller.ts`, `deterministic-evaluator.ts` | Engine never runs toolchains; UI sends `{}`. |
| **AI behavioral & security reasoning** | Multi-focus reasoning over diffs, context, impact, history | Single optional `/chat/completions` call (`AI_PROVIDER=none` default) | Partially Implemented | `decision-engine.service.ts` (`runOptionalAiReasoning`), `ai.service.ts`, `openai-compatible.adapter.ts` | Disabled by default; omits `impactReport`, rollovers, and specialized checks; fails review on provider error. |
| **Finding evidence verification** | Validate file, line bounds, snippet, and symbol against source | Checks `knownFiles.has(filePath)` only | Partially Implemented | `decision-engine.service.ts` | Fabricated line numbers/claims are not caught; AI findings cannot escalate when verified critical. |
| **Suggested fixes & review comments** | Concrete remediation & verification questions | Prose `description` and `whyItMatters` only | Missing | `decision-engine.types.ts` (`ReviewFinding`) | No `suggestedFix` field or actionable patch guidance. |
| **Honest scoring & recommendations** | Separate verification status from score; gate unverified approval | Defaults unevaluated correctness/logic/quality to `100/100` | Partially Implemented | `scoring-model.ts`, `decision-engine.types.ts` | Produces `91/100 Approve With Comments` on unverified PRs. |
| **Feedback & controlled calibration** | Persist developer feedback and tune noisy non-critical rules | `FeedbackLearningService` stores actions and applies calibration rules | Implemented and Verified | `feedback-learning.service.ts`, `decision-engine.service.ts` | Does not supply repo conventions into AI prompts. |
| **Reviewer DX dashboard & workflow** | Asynchronous review progress, semantic walkthrough, clear risks | Angular SPA calls synchronous `/reviews/execute`; displays stats & raw cards | Partially Implemented | `pr-review-dashboard.component.html`, `repository-dashboard.component.ts` | Lacks async worker polling, inline semantic diff summary, coverage breakdown, and fix blocks. |
| **Tenant isolation, token auth & redaction** | Tenant scoping, hashed tokens, safe Git paths, AI secret redaction | `SecurityModule`, `redactSecrets`, `path-sanitizer`, `security_audit_logs` | Implemented and Verified | `app/backend/src/infrastructure/security/` | Auth toggle defaults `false` in dev; no Angular token UI yet. |

---

## E. Reference Benchmark (`HRMS PR #1`)

Observed live against external repository `/repos/HRMS` (`880` tracked files, `3,066` symbols, `4,464` imports, `24,359` references):

- **Repository:** `HRMS`
- **Commit:** `9cf971834dd5850dcfc1c2fd5ea8a45097614bb2` (`master` → `feature/pr-review-check`)
- **PR:** `#1 — Made Resignation Dynamic` (`8` changed files: C# API/Application/Infrastructure backend + TypeScript/React frontend)
- **Observed Baseline Result (`2026-12-25`):**
  - **Score / Recommendation:** `91/100 — approve_with_comments` (`aiUsed: false`, `contextQuality: limited`)
  - **Dimension Breakdown:** `technical_correctness: 100`, `logic_behavior: 100`, `code_quality: 100`, `test_confidence: 90` (`det-tests-missing`), `business_compliance: null` (`not_evaluated`), `change_risk: 40` (`26` high-impact files, `1` medium)
  - **Audit Observations & Unvalidated Risks in the Diff (requiring validation, not automatically confirmed defects):**
    1. **Authorization role modifications (`ResignationsController.cs`):** `[Authorize(Roles = "Hr")]` changed to `[Authorize(Roles = "HR,Admin")]` and manager endpoints changed from `"Manager"` to `"Manager,HR,Admin"`. If existing identity tokens emit `"Hr"` case-sensitively or manager approvals are meant to stay restricted, this introduces an access-control risk requiring verification.
    2. **Latest-resignation selection assumption (`ResignationRepository.cs`):** `GetByEmployeeIdAsync` added `.Include(r => r.Employee)` and `.OrderByDescending(r => r.CreatedAt).FirstOrDefaultAsync()`, altering multi-record selection semantics (e.g., if withdrawn and active records coexist) without test verification.
    3. **Missing build, typecheck, and test verification:** Zero `.NET` or frontend build/test checks ran, and no matching unit/integration tests were modified or discovered (`impactedTestsCount: 0`).
    4. **Generic symbol-collision impact noise:** Matching the TypeScript type symbol `"Status"` from `StatusChip.tsx` across the repo inflated `highImpactCount` to `26`.

---

## F. Product Direction

> **"We are not building another Git diff viewer with an AI-generated summary. We are building a PR Review Decision Engine."**

Future engineering closes the intelligence gap on top of the existing 4-engine foundation (`Repository Intelligence`, `Context Engine`, `Impact Analysis`, `Decision Engine`) per `docs/PRODUCT_ALIGNMENT_ROADMAP.md`, keeping `docs/DEVELOPMENT_ROADMAP.md` (`Phase 0`–`Phase 13`) intact as the historical foundational implementation record.

---

## G. Post-A6 Audit Follow-Up (`2026-12-27`, Commit `dd2b38d`)

A follow-up read-only **Post-A6 System and Product Acceptance Audit** was completed on `2026-12-27` at commit `dd2b38d` and is preserved in `docs/POST_A6_SYSTEM_PRODUCT_ACCEPTANCE_AUDIT.md` (the `2026-12-25` baseline in Sections A–F above remains untouched as the historical pre-alignment record).

- **Progress observed:** The system evolved beyond a basic diff scanner into an AI-assisted review workflow (`HRMS PR #1` shifted from `91/100 approve_with_comments` to `81/100 needs_review`, with grounded findings on `ResignationsController.cs` and `ResignationMapper.cs`, reduced impact noise `27 -> 10`, source evidence checks, and async worker execution).
- **Milestone acceptance reassessment (`2026-12-27`):** `A2` (Change Understanding) and `A5` (Evidence Verification) are accepted/verified; `A1`, `A3`, `A4`, and `A6` remain **Partially Verified**. Overall product acceptance and production readiness remain **Not Ready**.
- **Ten key remaining gaps feeding Post-A6 Stabilization (`S1`–`S6`):** (1) summary vs behavioral AI coverage collapsed in `aiUsed`; (2) `logic_behavior` can score `100/100` without actual behavioral reasoning; (3) `test_confidence` can score `80/100` when zero tests executed; (4) approval gate permits AI + build without tests; (5) AI feedback `ruleKey` (`"ai"`) is overly broad; (6) duplicate AI + deterministic missing-test findings; (7) stale context session reuse on re-runs; (8) working-tree `ripgrep` contract search instead of commit lookup; (9) target repo build/typecheck/lint/test execution absent; and (10) permissive security defaults (`SECURITY_AUTH_REQUIRED=false`, open CORS, unset `ALLOWED_REPO_ROOTS` and `GITHUB_WEBHOOK_SECRET`, missing Docker Roslyn).
- **Next stabilization step:** `S1 — Decision Integrity` (`Ready`, `Not Started` in `docs/PRODUCT_ALIGNMENT_ROADMAP.md`).
