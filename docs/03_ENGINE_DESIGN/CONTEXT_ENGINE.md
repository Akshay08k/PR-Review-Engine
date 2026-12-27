# Context Engine

## 1. Purpose

The Context Engine aims to build a relevant understanding of a Pull Request and the software system it changes.

It addresses the problem that reviewers manually gather information from multiple places before they can confidently evaluate a change.

### Responsibility boundary

The Context Engine is responsible for gathering, organizing, preparing, managing, and delivering context to the Decision Engine, preserving a **PR diff-first** approach and retrieving relevant repository context rather than loading the entire codebase.

It is **not** responsible for evaluating whether a PR is correct or incorrect. Evaluation, finding classification, and recommendation belong to the Decision Engine.

It is also distinct from **Repository Intelligence**, which serves as the shared, reusable, source-code-first foundation (progressively analyzing file structures, symbols, imports, references, dependencies, data interactions, and execution paths via incremental indexing) consumed by both the Context Engine and Impact Analysis.

### Implementation context (confirmed technology baseline)

The Context Engine is implemented as part of the modular **TypeScript** backend using **NestJS** on **Node.js (LTS)**, initiated through an on-demand PR review processing workflow with background worker separation. It leverages **PostgreSQL** (relational storage and graph-like relationship traversal initially, keeping persistent repository knowledge separate from temporary PR context and context cache), **Git CLI**, and **ripgrep and indexed search**, while consuming **Repository Intelligence** (which uses **Tree-sitter** for common syntax-level parsing and specialized analyzers such as **Roslyn** for C# semantic analysis).

Unresolved context retrieval, ranking, and batching algorithms remain open until implementation provides evidence.

## 2. Starting point

The PR is the natural starting point. The engine should inspect the change and use it to guide further discovery.

Potential starting information includes:

- PR title.
- PR description.
- Source and target branches.
- Changed files and diff.
- Commit messages.
- Branch name.

A title or description may be absent, vague, or inaccurate. The diff and repository must therefore remain important sources.

## 3. Candidate context sources

The following sources have been discussed. Their availability depends on repository host, project configuration, and access that may be granted in a future design.

| Source | Potential contribution | Current view |
|---|---|---|
| PR diff | Exact additions, deletions, and modifications | Foundational |
| Changed file content | Full local context around changed lines | Foundational |
| Surrounding code | Callers, callees, related classes, interfaces, models, services | Very high value |
| Related implementations | Existing patterns and comparable workflows | High value |
| Tests | Expected behavior, assertions, regression coverage | High value |
| PR title and description | Developer-stated intent and scope | Useful when present |
| Commit messages and branch name | Additional clues about intent | Supplementary |
| Git history and prior PRs | Earlier decisions, bug fixes, reversions, and evolution | High value when relevant |
| Work items / tickets | Problem statement, acceptance criteria, reproduction steps | High value when linked |
| Database schema and SQL objects | Nullability, constraints, relationships, procedures, triggers | Context-dependent |
| API contracts and consumers | Request/response expectations and breaking-change impact | Context-dependent |
| Documentation / specifications | Business rules, architecture, operating procedures | Useful when available |
| PR comments / discussion | Clarifications and reviewer/developer decisions | Supplementary |

This table is a candidate inventory, not a commitment to integrate every source in the first version.

## 4. Example of context discovery

Suppose a PR modifies `SupplierService.CreatePurchaseOrder()`.

Potential discoveries include:

1. The changed method and its diff.
2. The method's callers and dependencies.
3. Supplier validation services or similar implementations.
4. Tests covering purchase-order creation and supplier status.
5. Supplier entity definitions and relevant database constraints.
6. Recent changes to the same method or workflow.
7. A linked work item, if one exists.
8. Relevant API or UI consumers, if the change affects a contract.

The purpose is to assemble context specifically relevant to the changed behavior, not to crawl everything without a reason.

## 5. Context quality and availability

The engine should be able to work with different levels of available context:

### Rich context
PR, linked work item, acceptance criteria, tests, documentation, and repository context.

### Limited context
PR title or description, diff, changed files, and repository context.

### Minimal context
Diff and repository context, perhaps with commit messages.

The review should still proceed where possible. The output should identify limitations and avoid claiming that unavailable requirements were verified.

## 6. Context Management architecture — proposed direction

**Status:** Proposed approach (not a finalized implementation specification).

The proposed direction is **Hybrid Context Management with an Ephemeral-First approach**. Rather than treating all context uniformly, Context Management is organized into **three independently managed layers** with distinct purposes and lifecycles—and remains distinct from persistent **Repository Intelligence** (the shared codebase-analysis foundation).

### Layer 1 — PR Context Session

**Purpose:** Manage context specific to an individual PR review.

**Proposed characteristics:**
- Each PR review receives its own dedicated context session.
- Every session is tied to an exact commit SHA.
- It manages intermediate processing results and the final consolidated context bundle.
- Temporary context can be reused during the same review.
- A new commit must not silently reuse a previous commit's PR-specific context.
- Sessions expire automatically according to their retention policy.

### Layer 2 — Reusable Context Cache

**Purpose:** Avoid repeatedly performing expensive context preparation when previously generated information is still valid.

**Potential reusable information:**
- Parsed file structures.
- Symbol and dependency information.
- File fingerprints.
- Other reusable structural processing results.

**Proposed characteristics:**
- Cache entries can be reused across PR reviews.
- Cache identity and freshness must be validated using repository revisions and content changes before reuse.
- Invalid or stale entries must be refreshed.
- The reusable cache has a lifecycle independent of PR Context Sessions and persistent Repository Intelligence.

Selective reuse is the guiding principle: not every type of context should be cached.

### Layer 3 — Context History

**Purpose:** Preserve selected historical knowledge that may improve future PR reviews.

**Potential historical information:**
- Previous PR history.
- Previous review discussions and decisions.
- Historical code changes.
- Relevant follow-up changes.

**Proposed characteristics:**
- Historical information is persisted separately from temporary PR sessions and the reusable cache.
- It can be retrieved when relevant to a future review.
- Old decisions are treated as historical evidence, not automatically as current business rules.
- It has an independent retention policy.

These three layers differ in purpose and lifecycle; expiring or cleaning up one layer must not implicitly invalidate or delete the others.

## 7. Context lifecycle — proposed flow

At a high level, the Context Engine manages the following lifecycle for a PR review:

1. PR review starts.
2. A commit-specific PR Context Session is created.
3. The Reusable Context Cache is checked.
4. Valid reusable information is retrieved.
5. Missing or invalid information is prepared.
6. Large workloads are processed in manageable units.
7. Intermediate results are maintained within the session.
8. Context is consolidated into a structured bundle.
9. The bundle is handed over to the Decision Engine.
10. The temporary PR Context Session eventually expires and is cleaned up.

The Decision Engine consumes the prepared context bundle and is **not** responsible for managing context storage, batching, or cache invalidation.

## 8. Context size and resource management

**Status:** Proposed direction; exact algorithms and budgets remain open.

The system must not assume that every PR needs the same amount of context or processing resources, nor that an entire PR can always be processed in a single operation or fit into one AI context window.

In particular, while unusually large PRs—such as agentic-AI-generated PRs containing 400 or more changed files—are not the normal case, the architecture must be able to handle them.

### Batch-Based Context Processing

**Proposed direction:** The Context Engine should eventually support:

1. Breaking large workloads into manageable processing units.
2. Processing units independently where appropriate.
3. Grouping related files when their relationships require joint analysis.
4. Saving intermediate processing results.
5. Combining results into a consolidated context bundle.

No fixed batch size (such as 100 files) is established as a final decision. Actual grouping and batch sizing should eventually consider:
- File count.
- File size.
- Token consumption.
- Structural complexity.
- Relationships and dependencies between files.
- Available processing resources.

### Context Rollover

When an AI processing context approaches its available capacity, the engine should support **context rollover**:

- Preserve the important information from completed work.
- Generate a structured summary of progress.
- Retain references to original files, code locations, and evidence.
- Carry forward unresolved items and relevant relationships.
- Continue processing using a fresh context window.

**Important:** Do not rely only on summaries, as summaries may lose technical details. Original evidence and structured intermediate results must remain accessible so later processing can refer back to them. The overall process should continue without requiring all information to fit into a single AI context window.

*Open design details:* The exact batching algorithm, context budget calculation, and rollover mechanism remain unresolved.

## 9. Failure handling and recovery

**Status:** Fundamental system requirement (proposed capabilities; detailed policies remain open).

Failure handling is a core requirement of the Context Engine. The system should support:

- Configurable maximum retry counts.
- Automatic retries for retryable failures.
- Appropriate retry delays.
- Recording failure details.
- Avoiding unnecessary repetition of successfully completed processing.
- Distinguishing retryable failures from permanent failures.

Once the maximum retry count is reached, the review should be marked unsuccessful rather than retrying indefinitely. The system must not imply that it can always recover from every failure.

The user-facing experience on failure should be graceful. Example message:

> "We couldn't complete the PR review right now. Our system has recorded the issue, and we're looking into it. Please try again later."

*Open design and implementation decisions:* Detailed retry policies, failure classification rules, recovery checkpoints, and retry configurations remain open.

## 10. Retention and cleanup policies

**Status:** Initial default proposed; detailed per-layer policies remain open.

- **Initial default (Proposed):** Default temporary PR Context Session retention is **7 days**.
- Expired PR Context Sessions are removed automatically.
- A scheduled cleanup process periodically identifies and removes expired sessions.
- Cleanup must not unintentionally delete the Reusable Context Cache or Context History.
- Different context layers must have independent retention policies.

### Future monetization consideration

**Status:** Future consideration (not finalized).

Retention duration may eventually vary by subscription plan (for example, different plans offering different retention windows). Subscription plans and commercial durations are not finalized at this stage, but the system should conceptually support configurable retention rather than hardcoding seven days into every part of the design.

## 11. Context representation — open design

A future design needs to decide how discovered information is represented and stored for evaluation. Possible metadata to consider:

- Source type and source identifier.
- Repository path and line range, where applicable.
- Relationship to changed files or symbols.
- Whether the information is explicit or inferred.
- Retrieval reason.
- Freshness or commit/version association.
- Confidence or reliability.
- Whether the context supports or contradicts a finding.

These are design considerations, not a finalized schema.

## 12. Important open questions

- How does the engine identify relevant symbols and dependencies?
- How far should it follow callers and callees?
- How should it search for similar implementations?
- When is Git history worth retrieving?
- How does it avoid irrelevant or excessive context?
- How should it handle conflicting sources?
- How should context be bounded, ranked, and deduplicated?
- Which integrations are necessary for an initial prototype?
- How should batch size be calculated dynamically?
- How should related files be grouped for processing?
- What should the context rollover mechanism preserve?
- How should cache identity and invalidation work?
- How should processing checkpoints be stored?
- How should retryable and permanent failures be classified?
- What should the detailed retention policy be for each context layer?

## 13. Current boundary

Security, repository permissions, data handling, tenant isolation, and compliance SLAs are governed outside Context Engine design (foundational tenant/token/redaction controls implemented in Phase 11; enterprise compliance/policies remain `Deferred` in `docs/04_DISCOVERY/OPEN_QUESTIONS.md`).

---

## 14. Audited limitations & target AI context contract (`2026-12-25` Alignment)

Per `docs/PRODUCT_REALITY_REVIEW.md`, the Phase 5 Context Engine implementation (`context-engine.service.ts`) enforces commit-specific sessions, cache reuse, checkpoints, and `RolloverState`, but has structural retrieval limitations that constrain downstream AI reasoning:

### Audited retrieval & handoff limitations (`Current Baseline`)
- **Arbitrary file excerpt truncation:** Cached file payloads truncate to the first `8,000` characters (`loadFileViaCache`), and Decision Engine AI reasoning slices items again to the first `15` bundle items at `1,500` characters each.
- **Missing hunk-centered context:** Full enclosing function/method/component bodies and local definitions around changed diff hunks are not selectively sliced.
- **Missing effective API/DTO contract matching:** Cross-layer consumers (such as backend controller endpoints/DTOs paired with frontend API clients) are not semantically matched; JS/TS relative-import resolution (`KnowledgeRepository.resolveRelativeImport`) ignores C# `using` directives and path aliases.
- **Incomplete test discovery:** `findMatchingTestPaths` matches test files primarily by filename basename substrings rather than symbol references, imports, or callers.
- **Metadata-only rollover & unused multi-batch consumption:** `ContextBatchingService.buildRolloverState` records batch metadata, yet downstream AI reasoning does not iterate across batches or consume `RolloverState` continuity.

### Intended context output for downstream AI reasoning (`Verified — Milestone A3`)
Implemented in **Milestone A3** (`context-slicer.ts`, `context-budget.ts`, `context-engine.service.ts`, `impact-ranker.ts`, `ChangeUnderstandingService`, `DecisionEngineService`):
- Changed code and unified diff hunks.
- Enclosing symbols and method/class/component bodies around modified lines.
- Relevant callers and callees (and call-site snippets).
- Related API, DTO, schema, and authorization contracts.
- Matching tests discovered via symbol/reference relationships as well as naming (with the explicit limitation that absence of matching test files in the context bundle does **not** prove the repository lacks a test suite).
- Relevant `Context History` and `Feedback Learning` conventions.
- Explicit context limitations, coverage gaps, and evidence provenance (`explicit` vs `inferred`, exact commit/file/line pointers).

### Context Correctness Hardening (`Partially Verified — Milestone S2`, `2026-12-27`)
- **Explicit & automatic re-run freshness:** `ContextEngineService` checks session expiration, `tokenBudget` changes, and post-session repository indexing (`indexedAt > session.updatedAt`), and `ReviewOrchestratorService` / Angular `Re-run Review` propagate explicit `forceRecompute`; `resetSessionForRecompute` resets `retry_count = 0` while Layer 2 `reusable_context_cache` remains valid per `(repositoryId, filePath, contentHash)`.
- **Commit-pinned contract lookup:** `ContextEngineService` invokes `RepositoryKnowledgeService.searchText(..., { commitSha: headCommitSha })`, routed through `GitService.searchTextAtRevision` (`git grep` on exact commit objects), ensuring uncommitted local working-tree files never leak into PR context.
