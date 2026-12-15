# AGENTS.md — PR Review Engine

This file consolidates working context, architectural boundaries, and development workflow rules for AI agents and contributors.

## 1. Project Identity & Current Status

- **Project:** PR Review Engine
- **Stage:** Iterative module-by-module implementation (`Build → Observe → Evaluate → Refine → Integrate`), shifted from initial product discovery on `2026-12-10` per `docs/01_PROJECT_GOVERNANCE/PROGRESS.md`.
- **Repository contents:** Documentation baseline only so far; module-by-module implementation is beginning (do not mark any module implemented or verified without code and test evidence).
- **Vision (`docs/02_PRODUCT_DEFINITION/PROJECT_OVERVIEW.md`):** Help human reviewers make faster, more consistent, evidence-based PR decisions. This is **not** a thin LLM diff-comment wrapper and **not** a replacement for human accountability.
- **Confirmed Development Direction:**
  1. Implement architectural decisions that are already confirmed.
  2. Develop the system module by module.
  3. Test each module independently.
  4. Inspect actual runtime behavior and generated outputs.
  5. Identify missing functionality, unnecessary complexity, inefficiencies, and architectural gaps.
  6. Refine the implementation based on evidence.
  7. Integrate modules and verify that their responsibilities and interfaces fit together.
  - Additional architectural decisions are made when implementation exposes a genuine need for them.

### Status & Decision Vocabulary (`README.md`, `docs/04_DISCOVERY/OPEN_QUESTIONS.md`)
Use these labels strictly and never upgrade a status to `Confirmed`, `Implemented`, or `Verified` without evidence:
- `Confirmed` — Explicitly agreed architectural or product decision.
- `Under Implementation` — Confirmed decision currently being developed or tested.
- `Proposed` — Candidate direction, not yet approved as final.
- `Agreed principle` — Guiding principle accepted in discussion.
- `Deferred` — Intentionally postponed until implementation provides sufficient evidence.
- `Newly Identified` — Genuine question discovered during implementation.
- `Implemented` — Built in code (not yet verified unless tested).
- `Tested and Verified` — Built and verified with passing tests and inspected outputs.

---

## 2. Source-of-Truth Documentation Map

Read relevant documents before modifying a module:

1. `README.md` — Entry point, scope boundaries, reading order, and status vocabulary.
2. `docs/02_PRODUCT_DEFINITION/PROJECT_OVERVIEW.md` — Vision, problem statement, core components, and non-goals.
3. `docs/02_PRODUCT_DEFINITION/PRODUCT_PRINCIPLES.md` — Agreed guiding principles (1–18).
4. `docs/03_ENGINE_DESIGN/CONTEXT_ENGINE.md` — Context Engine responsibilities, 3-layer Context Management, large-PR batching/rollover, failure handling, and retention.
5. `docs/03_ENGINE_DESIGN/DECISION_ENGINE.md` — Decision Engine evaluation dimensions, evidence types, finding classification, and open scoring questions.
6. `docs/04_DISCOVERY/OPEN_QUESTIONS.md` — Confirmed, Under Implementation, Deferred, and Newly Identified questions.
7. `docs/01_PROJECT_GOVERNANCE/PROGRESS.md` — Implementation-oriented progress tracker and update log.
8. `docs/01_PROJECT_GOVERNANCE/AGENT_GUIDE.md` — Contributor and AI agent rules.

---

## 3. Agreed / Established Product Principles (`docs/02_PRODUCT_DEFINITION/PRODUCT_PRINCIPLES.md`)

1. **Review with existing context:** Work effectively whether context is rich or minimal beyond the diff.
2. **Context is discovered, not only supplied:** Start from the PR and discover relevant context rather than forcing manual attachments.
3. **Missing context ≠ defect:** Unverifiable behavior (e.g., no linked business requirement) must be reported as not independently verifiable, not penalized with a defect or failing score.
4. **Separate facts, inferences, and unknowns:** Make evidence provenance explicit; never present uncertain inferences as confirmed defects.
5. **Findings require evidence:** Explain what is wrong or potentially wrong, why it matters, and cite supporting files, lines, tests, requirements, schemas, or history.
6. **Prefer deterministic evidence:** Use suitable deterministic tools for build, test execution, and static analysis rather than asking an LLM to guess results.
7. **Distinguish defects from concerns:** When expected behavior cannot be established, report a potential concern or unanswered question.
8. **Avoid indiscriminate collection:** Retrieve context relevant to the change and review question; do not ingest everything blindly.
9. **Scores must not hide blockers:** High aggregate scores must not neutralize critical defects.
10. **More than an LLM API wrapper:** Value comes from discovery, evidence gathering, evaluation orchestration, validation, explainability, and decision support.
11. **Context must be commit-specific:** PR-specific context must be tied to an exact commit; a new commit must not silently reuse a previous commit's PR-specific context.
12. **Reuse must not compromise freshness:** Reusable structural context may be shared only after validating identity and freshness; stale entries must be refreshed.
13. **Large workloads must be manageable:** Break large PRs (including 400+ file PRs) into manageable processing units.
14. **Context processing must not depend on one AI context window:** Support rollover while keeping original evidence and structured intermediate results accessible.
15. **Context lifecycle must be independently managed:** Temporary PR sessions, reusable structural cache, and historical context have independent retention and cleanup lifecycles.
16. **Repository intelligence is a shared foundation:** Source-code-first, progressive, incremental repository intelligence is shared rather than duplicated per module.
17. **Build, observe, and refine iteratively:** Implement confirmed capabilities module by module, inspect real outputs, and resolve deferred details when implementation provides evidence.
18. **Modular, language-agnostic analysis with specialized analyzers:** Build the modular backend in TypeScript (`Node.js LTS`) while keeping Repository Intelligence language-agnostic (`Tree-sitter` + specialized analyzers such as `Roslyn` for C#).

---

## 4. Confirmed Module Boundaries & Architectural Principles

### Repository Intelligence
- Reusable foundation shared across consumers—not built exclusively for Impact Analysis.
- Follows a source-code-first approach.
- Progressively analyzes file structures, symbols, imports, references, dependencies, data interactions, and execution paths.
- Prefers incremental indexing and reusable repository intelligence.
- Do not prematurely commit to a particular graph database or unnecessarily deep analysis strategy.

### Context Engine (`docs/03_ENGINE_DESIGN/CONTEXT_ENGINE.md`)
- Preserves the PR diff-first approach and retrieves relevant repository context rather than loading the entire codebase.
- Maintains a clear distinction between **persistent Repository Intelligence**, **Reusable Context Cache**, and **temporary PR Context Sessions** (plus **Context History**).
- Supports large PRs, bounded processing, checkpoints, and context handoff/rollover.
- Validates context freshness using repository revisions and content changes.
- Delivers a prepared context bundle to the Decision Engine; does not evaluate PR correctness.

### Impact Analysis
- Consumes **Repository Intelligence** rather than owning a separate repository model.
- Uses available source-level relationships to identify potentially affected code.
- Refines impact identification, ranking, and retrieval as implementation provides evidence.

### Decision Engine (`docs/03_ENGINE_DESIGN/DECISION_ENGINE.md`)
- Consumes the prepared context bundle from the Context Engine.
- Evaluates code changes and produces evidence-backed findings, a score, and an explainable recommendation.
- Implement confirmed evaluation capabilities first; keep unresolved scoring details (weights, thresholds, exact formula) open until practical evaluation provides useful evidence.

### Deferred Areas (`docs/04_DISCOVERY/OPEN_QUESTIONS.md`)
- Security, repository permissions, tenant isolation, compliance, and unresolved scoring/storage/batching details remain **Deferred** until implementation provides evidence or they are explicitly prioritized.

---

## 5. Confirmed Technology Baseline & Modular Architecture

### Technology Baseline (`Confirmed` on `2026-12-10`)
These are confirmed technology choices, not proof that every component has been implemented yet:

| Area | Technology |
|---|---|
| Backend language | TypeScript |
| Runtime | Node.js (LTS) |
| Backend framework | NestJS |
| Frontend | Angular |
| Primary database | PostgreSQL |
| Syntax parsing | Tree-sitter |
| C# semantic analysis | Roslyn |
| Git operations | Git CLI |
| Repository text search | ripgrep and indexed search |
| AI integration | Provider-independent adapter |
| Deployment packaging | Docker |

### Modular Architecture & Language-Agnostic Boundary
- **Primary backend:** TypeScript with **NestJS** on Node.js (LTS) for application backend, orchestration, background workers, and engine implementation.
- **Modular backend first:** Begin with a modular backend rather than splitting into microservices; keep API and background worker responsibilities logically separated, with PR review initiated via an on-demand processing workflow.
- **Storage approach:** Keep persistent repository knowledge separate from temporary PR context and context cache; prefer relational storage (PostgreSQL) and graph-like relationship traversal initially without introducing a graph database unless demonstrated need arises.
- **Language-agnostic analysis:** The TypeScript backend is **not** a limitation on supported repository languages. Repository Intelligence remains language-agnostic at the architecture level—using **Tree-sitter** for common syntax-level analysis across languages and specialized analyzers such as **Roslyn** for deeper C# semantic analysis.

### Explicitly Deferred Technology Decisions (`Deferred`, not rejected)
Do **not** introduce these into the confirmed stack without a documented reason and explicit decision:
- **Rust:** may be introduced later for measured performance-sensitive components.
- **Go / Python:** no initial requirement.
- **Redis / Dedicated message broker / Graph database:** deferred until workload, concurrency, or relationship traversal requirements justify them.
- **Microservices:** deferred until module boundaries or scaling requirements justify them.
- **Job-processing implementation:** initially evaluate a durable PostgreSQL-backed job mechanism; a dedicated queue can be considered later.

---

## 6. Development Workflow & Mandatory Rules for AI Agents

1. **Read before acting:** Read relevant architecture and governance documents before modifying or creating a module.
2. **Follow the confirmed stack:** Implement backend modules in TypeScript on Node.js (LTS) using the confirmed technology baseline; do not introduce deferred technologies (`Rust`, `Go`, `Python`, `Redis`, dedicated message broker, graph database, microservices) without a documented reason and decision.
3. **Respect module boundaries and contracts:** Keep Repository Intelligence, Context Engine, Impact Analysis, and Decision Engine responsibilities distinct; do not duplicate repository models or leak storage/cache concerns into the Decision Engine.
4. **Do not introduce unrelated architectural changes:** Stay within the scope of the module being implemented or refined.
5. **Do not implement deferred decisions without a concrete reason:** Leave `Deferred` items postponed unless implementation exposes a concrete need and the project owner agrees.
6. **Make uncertainty explicit:** Never convert assumptions, suggestions, or proposed solutions into `Confirmed` decisions.
7. **Record newly discovered questions:** Add genuine questions uncovered during implementation under `Newly Identified` in `docs/04_DISCOVERY/OPEN_QUESTIONS.md`.
8. **Keep documentation aligned:** Update relevant documentation when implementation changes an established decision or module contract.
9. **Test and inspect actual outputs:** Run appropriate tests for each module and inspect actual runtime outputs.
10. **Evidence-based reporting:** Never claim a module works, is implemented, or is verified without supporting code and test evidence.
11. **Update `docs/01_PROJECT_GOVERNANCE/PROGRESS.md` accurately:** Distinguish architecture agreed upon, modules ready for implementation, in progress, implemented (unverified), and tested & verified.
