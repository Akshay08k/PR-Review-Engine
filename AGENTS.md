# AGENTS.md — PR Review Engine

This file consolidates working context, architectural boundaries, and development workflow rules for AI agents and contributors.

## 1. Project Identity & Current Status

- **Project:** PR Review Engine
- **Stage:** Post-A6 Stabilization (`Post-A6 Stabilization Track` `S1`–`S6` in `docs/PRODUCT_ALIGNMENT_ROADMAP.md`) building on `A1`–`A6` and the verified Phases 0–11 foundational baseline (`docs/DEVELOPMENT_ROADMAP.md`).
- **Repository status:** Phases 0–11 foundational modules and `app/` (`NestJS` backend + `Angular` frontend + `PostgreSQL` migrations `001`–`009`) are implemented/verified as technical baseline, Milestones `A1`–`A6` historical records stand at `A1`–`A5` `Verified` and `A6` `Testing`, and **Milestone S1 (`Decision Integrity`)** is `Verified` (`2026-12-27`). Per the `2026-12-27` **Post-A6 System & Product Acceptance Audit** (`docs/POST_A6_SYSTEM_PRODUCT_ACCEPTANCE_AUDIT.md`, commit `dd2b38d`), **Milestone S2 (`Feedback and Context Correctness`)** is the next active task (`Ready`, `Not Started`).
- **Vision (`docs/02_PRODUCT_DEFINITION/PROJECT_OVERVIEW.md`):** Help human reviewers make faster, more consistent, evidence-based PR decisions. We are building an AI-powered **PR Review Decision Engine**, **not** another Git diff viewer with an AI-generated summary and **not** a replacement for human accountability.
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
3. `docs/02_PRODUCT_DEFINITION/PRODUCT_PRINCIPLES.md` — Agreed guiding principles (1–24).
4. `docs/PRODUCT_REALITY_REVIEW.md` & `docs/POST_A6_SYSTEM_PRODUCT_ACCEPTANCE_AUDIT.md` — `2026-12-25` pre-alignment reality review and `2026-12-27` Post-A6 product acceptance audit (`dd2b38d`) establishing the `S1`–`S6` stabilization gaps.
5. `docs/PRODUCT_ALIGNMENT_ROADMAP.md` — Execution source of truth for Milestones `A1`–`A6` and the **Post-A6 Stabilization Track (`S1`–`S6`)**.
6. `docs/DEVELOPMENT_ROADMAP.md` — Historical foundational technical implementation roadmap (Phases `0`–`13`).
7. `docs/03_ENGINE_DESIGN/CONTEXT_ENGINE.md` — Context Engine responsibilities, 3-layer Context Management, current retrieval gaps, and downstream AI context requirements.
8. `docs/03_ENGINE_DESIGN/DECISION_ENGINE.md` — Decision Engine evaluation dimensions, evaluation honesty, recommendation rules, hybrid intelligence pipeline, and open scoring questions.
9. `docs/04_DISCOVERY/OPEN_QUESTIONS.md` — Confirmed, Under Implementation, Deferred, and Newly Identified questions.
10. `docs/01_PROJECT_GOVERNANCE/PROGRESS.md` — Current project checkpoint and update log.
11. `docs/01_PROJECT_GOVERNANCE/AGENT_GUIDE.md` — Contributor and AI agent rules.

---

## 3. Agreed / Established Product Principles (`docs/02_PRODUCT_DEFINITION/PRODUCT_PRINCIPLES.md`)

### Principles Highlight (`docs/02_PRODUCT_DEFINITION/PRODUCT_PRINCIPLES.md`)
Core principles 1–18 govern PR diff-first discovery, commit-specific context, 3-layer separation, bounded batching/rollover, shared Repository Intelligence, and modular language-agnostic analysis; principles 19–24 reinforce **evidence over assumptions**, **uncertainty over false confidence**, **behavioral impact over dependency proximity**, **verified findings over unsupported AI opinions**, **human accountability over automated approval**, and **meaningful review outcomes over technical statistics**. See `docs/02_PRODUCT_DEFINITION/PRODUCT_PRINCIPLES.md` for full definitions.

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

1. **Always inspect existing implementation before changing code:** Read relevant architecture docs and inspect the actual runtime code before modifying or creating a module.
2. **Consult `docs/PRODUCT_REALITY_REVIEW.md` and `docs/POST_A6_SYSTEM_PRODUCT_ACCEPTANCE_AUDIT.md` for known product gaps:** Understand which capabilities are verified, partially verified, mocked, or missing rather than assuming docs or UI labels equal intelligence.
3. **Consult `docs/PRODUCT_ALIGNMENT_ROADMAP.md` for current stabilization priorities:** Work from the active Post-A6 Stabilization milestone (`S1`–`S6`, currently `S2`) while preserving `A1`–`A6` and `docs/DEVELOPMENT_ROADMAP.md` (`Phase 0`–`13`) records intact.
4. **Follow the active milestone and its acceptance criteria:** Implement only the active milestone (currently `S2 — Feedback and Context Correctness`, `Ready` / `Not Started`) cleanly against its defined verification and acceptance bar.
5. **Do not automatically start the next milestone after completing one:** Verify acceptance criteria, report results, and wait for explicit direction before advancing milestones.
6. **Preserve the existing architecture unless evidence justifies a change:** Keep Repository Intelligence, Context Engine, Impact Analysis, and Decision Engine boundaries distinct, and follow the confirmed TypeScript/NestJS/PostgreSQL/Angular/Tree-sitter/Roslyn/Git/ripgrep/Docker stack without introducing `Deferred` technologies (`Rust`, `Go`, `Python`, `Redis`, dedicated message brokers, graph databases, microservices) without documented evidence and explicit agreement.
7. **Never mark functionality verified without running appropriate tests:** Run unit, integration, and acceptance checks and inspect real outputs before marking anything `Verified`.
8. **Distinguish implemented, partially implemented, mocked, and missing capabilities:** Apply the status vocabulary strictly; do not represent placeholder schemas or disabled adapters as working features.
9. **Do not confuse dependency relationships with actual behavioral impact:** Structural graph proximity or symbol-name matches do not automatically prove behavioral regression risk.
10. **Do not treat the absence of findings as proof of correctness:** Unevaluated dimensions and unexecuted checks must surface transparently (`not_evaluated` / `partially_evaluated`), never `100/100 evaluated`.
11. **Keep documentation synchronized with verified implementation changes:** Update `docs/01_PROJECT_GOVERNANCE/PROGRESS.md`, roadmaps, engine docs, and `docs/04_DISCOVERY/OPEN_QUESTIONS.md` (`Newly Identified`) when verified code changes established facts.
