# PR Review Engine

> Working project documentation — iterative module-by-module implementation (`Build → Observe → Evaluate → Refine → Integrate`)

## Purpose

This documentation captures the confirmed product direction, module boundaries, architectural principles, and open/deferred questions for the PR Review Engine.

**Important:** Confirmed architectural principles guide module-by-module implementation, while unresolved details remain classified as `Deferred` or `Newly Identified` until implementation provides evidence. Do not treat proposals or assumptions as confirmed decisions.

## Start here

1. Read `docs/02_PRODUCT_DEFINITION/PROJECT_OVERVIEW.md` for the product vision and problem.
2. Read `docs/02_PRODUCT_DEFINITION/PRODUCT_PRINCIPLES.md` for the principles that should guide decisions.
3. Read `docs/03_ENGINE_DESIGN/CONTEXT_ENGINE.md` and `docs/03_ENGINE_DESIGN/DECISION_ENGINE.md` for the two initial product pillars.
4. Read `docs/PRODUCT_REALITY_REVIEW.md` (`2026-12-25`) and `docs/POST_A6_SYSTEM_PRODUCT_ACCEPTANCE_AUDIT.md` (`2026-12-27`) for product audits, and `docs/PRODUCT_ALIGNMENT_ROADMAP.md` for Milestones `A1`–`A6` and Post-A6 Stabilization (`S1`–`S6`) alongside historical `docs/DEVELOPMENT_ROADMAP.md`.
5. Read `docs/04_DISCOVERY/OPEN_QUESTIONS.md` before proposing architecture or implementation.
6. Check `docs/01_PROJECT_GOVERNANCE/PROGRESS.md` before doing project work and update it when a meaningful decision or milestone is completed.
7. Follow `docs/01_PROJECT_GOVERNANCE/AGENT_GUIDE.md` (and `AGENTS.md`) when acting as an AI coding or research agent.

## Current scope

The project is structured around four core conceptual components:

- **Repository Intelligence:** shared, source-code-first foundation that progressively analyzes code structures, symbols, imports, references, dependencies, data interactions, and execution paths via incremental indexing.
- **Context Engine:** PR diff-first component that discovers, prepares, manages, and delivers relevant context bundles while maintaining separate lifecycles for temporary PR sessions, reusable context cache, and historical context.
- **Impact Analysis:** consumes Repository Intelligence to identify potentially affected code using source-level relationships.
- **Decision Engine:** evaluates the PR using the prepared context bundle and available evidence to produce evidence-backed findings, a score, and an explainable recommendation.

Enterprise compliance SLAs, external model data-egress policies, and unresolved scoring/threshold details remain intentionally deferred until evidence justifies them (`docs/04_DISCOVERY/OPEN_QUESTIONS.md`).

## Confirmed technology baseline

The following technology baseline is confirmed and implemented across the Phases 0–11 technical foundation (`app/`) and Milestones `A1`–`A6`, while Post-A6 stabilization (`S1`–`S6`, starting with `S1 — Decision Integrity`) is tracked under `docs/PRODUCT_ALIGNMENT_ROADMAP.md`:

- **Backend & runtime:** TypeScript with **NestJS** on Node.js (LTS), beginning with a modular backend (logically separating API and background worker responsibilities)
- **Frontend:** Angular
- **Database:** PostgreSQL (relational storage and graph-like relationship traversal initially)
- **Code & repository analysis:** Tree-sitter (common syntax-level parsing), Roslyn (specialized C# semantic analysis), Git CLI, and ripgrep / indexed search
- **AI & packaging:** Provider-independent AI adapter, Docker

Durable job-processing mechanism details, specific AI provider/model selection, `Redis`, dedicated message brokers, graph databases, microservices, and `Rust`/`Go`/`Python` remain `Open` or `Deferred`.

## Status & decision vocabulary

- **Confirmed:** explicitly agreed architectural or product decision.
- **Under Implementation:** confirmed decision currently being developed or tested.
- **Proposed:** a candidate direction, not yet approved as final.
- **Agreed principle:** a guiding principle accepted in discussion.
- **Deferred:** intentionally postponed until implementation provides sufficient evidence.
- **Newly Identified:** genuine question discovered during implementation.
- **Implemented:** built in code (not yet verified unless tested).
- **Tested and Verified:** built and verified with passing tests and inspected outputs.

Do not change a status to `Confirmed`, `Implemented`, or `Tested and Verified` without evidence.
