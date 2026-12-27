# Decisions, Open Questions, and Deferred Areas

This file tracks confirmed architectural decisions, items currently under implementation, questions deferred until implementation provides evidence, and genuine questions newly identified during implementation.

Do not convert assumptions, suggestions, or proposed solutions into `Confirmed` decisions.

---

## 1. Confirmed (Explicitly Agreed Architectural Decisions)

- **Development workflow:** Iterative module-by-module implementation following **Build → Observe → Evaluate → Refine → Integrate**; additional architectural decisions are made when implementation exposes a genuine need.
- **Repository Intelligence:** Shared, reusable, source-code-first foundation (not built exclusively for Impact Analysis); progressively analyzes file structures, symbols, imports, references, dependencies, data interactions, and execution paths via incremental indexing; no premature commitment to a particular graph database or unnecessarily deep analysis strategy.
- **Context Engine:** PR diff-first retrieval of relevant repository context rather than loading the entire codebase; clear separation between persistent Repository Intelligence, Reusable Context Cache, temporary PR Context Sessions, and Context History; support for large PRs, bounded processing, checkpoints, and context handoff/rollover; freshness validation using repository revisions and content changes.
- **Impact Analysis:** Consumes Repository Intelligence rather than owning a separate repository model; uses source-level relationships to identify potentially affected code; refines identification, ranking, and retrieval based on implementation evidence.
- **Decision Engine:** Consumes a prepared context bundle to evaluate code changes and produce evidence-backed findings, a score, and a recommendation; implement confirmed evaluation capabilities first while keeping unresolved scoring details open until practical evaluation provides evidence.
- **Technology baseline (`2026-12-10`, framework finalized `2026-12-15`):**
  - **Primary backend & runtime:** TypeScript with **NestJS** on Node.js (LTS), beginning as a modular backend with logically separated API and background worker responsibilities and an on-demand PR review processing workflow.
  - **Frontend & packaging:** Angular frontend; Docker deployment packaging.
  - **Storage:** PostgreSQL as primary database (relational storage and graph-like relationship traversal initially, keeping persistent repository knowledge separate from temporary PR context and context cache).
  - **Analysis & search:** Tree-sitter (common syntax-level parsing), Roslyn (specialized C# semantic analysis), Git CLI, ripgrep and indexed search; Repository Intelligence remains language-agnostic at the architecture level.
  - **AI integration:** Provider-independent adapter.

---

## 2. Under Implementation / Active Planning

- **Post-A6 Stabilization (`S1` — Decision Integrity, `Ready` / `Not Started`):** Resolving decision-integrity gaps identified in the `2026-12-27` audit (`docs/POST_A6_SYSTEM_PRODUCT_ACCEPTANCE_AUDIT.md`). (`Phase 0`–`11` and `A1`–`A6` implementation records remain tracked in `PROGRESS.md` and `PRODUCT_ALIGNMENT_ROADMAP.md`.)

---

## 3. Deferred (Postponed Until Implementation Provides Evidence)

These topics are intentionally postponed rather than resolved prematurely.

### Product definition
- What precise decision should the PR Review Engine help a reviewer make?
- Should the primary output be merge safety, overall review quality, or separate assessments?
- Which users and repository workflows should the first version support?

### Repository Intelligence & Impact Analysis
- How deep should progressive analysis (data interactions, execution paths) go in early iterations?
- How should impact identification, ranking, and retrieval be refined based on observed PRs?

### Context Engine
- What is the minimum viable set of context sources?
- How should relevant code be discovered from a diff?
- How should callers, callees, related implementations, and tests be selected?
- How should retrieval depth and context size be controlled?
- How should conflicting or stale context be handled?
- Should Git history be searched by default or only when signals justify it?
- Which work-management and documentation integrations matter first?
- How should batch size be calculated dynamically?
- How should related files be grouped for processing?
- What should the context rollover mechanism preserve?
- How should cache identity and invalidation work?
- How should processing checkpoints be stored?
- How should retryable and permanent failures be classified?
- What should the detailed retention policy be for each context layer?

### Decision Engine
- What are the final evaluation categories?
- What does the score represent?
- Which evidence is deterministic and which requires AI reasoning?
- How are findings classified and prioritized?
- How should confidence and missing context affect the result?
- What should happen when a critical finding exists despite a high score?
- What recommendation states and thresholds should exist?

### Technology and architecture
- **Job-processing implementation (`Open` / `Deferred`):** Initially evaluate a durable PostgreSQL-backed job mechanism; a dedicated queue can be considered later.
- **AI provider / model selection:** Specific LLM provider and model choices behind the confirmed provider-independent adapter.
- **Rust (`Deferred`, not rejected):** May be introduced later for measured performance-sensitive components.
- **Go (`Deferred`, not rejected):** No initial requirement.
- **Python (`Deferred`, not rejected):** No initial requirement.
- **Redis (`Deferred`, not rejected):** Deferred until workload and concurrency justify it.
- **Dedicated message broker (`Deferred`, not rejected):** Deferred.
- **Graph database (`Deferred`, not rejected):** Deferred; prefer relational storage and graph-like relationship traversal initially.
- **Microservices (`Deferred`, not rejected):** Deferred until module boundaries or scaling requirements justify them.
- How should context be represented, indexed, and retrieved in PostgreSQL?
- What validation strategy should be used for AI findings?
- What is the initial deployment and operating model (beyond confirmed Docker packaging)?

### Security and compliance
- Repository access and authorization.
- Data retention and deletion.
- Tenant isolation.
- Secret handling.
- Auditability and compliance requirements.
- Whether and how source code may be sent to external model providers.

---

## 4. Newly Identified (During Implementation & `2026-12-27` Post-A6 Audit)

Genuine architectural, policy, and technical questions discovered during `A1`–`A6` and the `2026-12-27` audit (`docs/POST_A6_SYSTEM_PRODUCT_ACCEPTANCE_AUDIT.md`):

### S1 Policy & Decision Integrity Questions (`Open — Must Inform S1/S6`)
- **Repositories without a test suite vs. unavailable test infrastructure:** When a repository legitimately has no automated test suite (or test execution tooling is unavailable/unconfigured in the review environment), should approval (`approve` / `approve_with_comments`) remain strictly blocked (`needs_review`), or should an explicit repository/PR policy allow qualified human/automated overrides with clear unverified disclosures?
- **Trustworthy CI-provided execution evidence:** Which external CI check payloads, signed webhooks, or check-run sources qualify as trustworthy execution evidence (`build`, `typecheck`, `lint`, `test`) rather than untrusted caller-supplied JSON flags?
- **Approval requirements under static + AI reasoning without tests:** When strong static checks (`build`/`typecheck`/`lint`) and source-verified AI behavioral reasoning run cleanly without automated tests, what explicit gate distinguishes `needs_review` from `approve_with_comments`?
- **Secondary numeric score behavior & validity threshold:** S1 Score Semantics Correction (`2026-12-27`) sets `MINIMUM_SCORE_WEIGHT_THRESHOLD = 0.45` (`45%`) plus `executionVerification` (`build || typecheck || test`, or trusted CI equivalents) as an initial candidate policy, withholding aggregate numeric score as `score: null` (`scoreStatus: 'not_scored'`) when coverage is insufficient so `10%` `change_risk` weight (`40/100`) never masquerades as overall code quality. `executionVerification` remains strictly distinct from `sufficientForApproval` (passing `test` execution + static/build + behavioral evidence). Once `S6` supplies build/test execution across repositories, is `45%` the right permanent threshold, should a partial `test + AI + change_risk` (`>= 45%`) combination continue publishing a numeric score alongside `needs_review`, and should dual scores (Code Quality Score vs. Execution Verification %) replace the single composite metric?
- **Test-suite absence verification:** How should Repository Intelligence reliably establish `no_test_suite_confirmed` vs. `no_test_suite_positively_identified` (without guessing from partial PR context)?

### S2–S6 & Architecture Questions (`Open / Deferred`)
- **AI feedback rule-key granularity (`S2`):** How should `extractRuleKey` group AI findings (e.g., by pass + focus area + category) so reviewer rejections calibrate noisy patterns without suppressing unrelated AI reasoning repo-wide?
- **External specification & `rich` context linkage (`S2`/`S5`):** What minimum work-item / acceptance-criteria input mechanism should unlock `contextQuality = 'rich'` and move `business_compliance` out of `not_evaluated`?
- **Multi-run `pr_reviews` auditability & commit-pinned search (`S2`/`S6`):** Should `pr_reviews` keep historical runs per PR revision instead of overwriting on `pr_revision_id`, and how should commit-pinned contract search handle alphabetical truncation (`maxResults: 12`) in large repositories so earlier files with many matches do not crowd out downstream consumer files?
- **S2 Deferred Audit Concerns (`Open / Deferred`):**
  - Should legacy bare `'ai'` historical rows in `review_feedback` continue displaying in `byRule` analytics for audit history (while safely excluded from `noisyRules` and `applyCalibrations`), or be backfilled/hidden?
  - Should non-critical `high`-severity AI `security_authorization` `potential_concern` rules be added to `PROTECTED_RULE_PREFIXES` alongside `det-secret` and `det-check` (currently only confirmed `critical` blockers and deterministic safety rules are protected from suppression)?
- **Docker Roslyn packaging (`S6`):** Should the `.NET 8` runtime and `RoslynAnalyzer.dll` live in an optional analyzer image profile or inside the default worker container?
