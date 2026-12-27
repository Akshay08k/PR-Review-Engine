# Guide for AI Agents and Contributors

## 1. Read before acting

Before proposing changes or implementation:

1. Read `README.md` and `AGENTS.md`.
2. Read `docs/02_PRODUCT_DEFINITION/PROJECT_OVERVIEW.md` and `docs/02_PRODUCT_DEFINITION/PRODUCT_PRINCIPLES.md`.
3. Read `docs/PRODUCT_REALITY_REVIEW.md` and `docs/PRODUCT_ALIGNMENT_ROADMAP.md` (alongside `docs/DEVELOPMENT_ROADMAP.md`).
4. Read the relevant engine document (`docs/03_ENGINE_DESIGN/CONTEXT_ENGINE.md`, `docs/03_ENGINE_DESIGN/DECISION_ENGINE.md`).
5. Read `docs/04_DISCOVERY/OPEN_QUESTIONS.md`.
6. Read the latest `docs/01_PROJECT_GOVERNANCE/PROGRESS.md`.
7. **Always inspect existing implementation** in `app/` before changing code or assuming capability status.

## 2. Preserve iterative implementation & decision discipline

This project has shifted from initial discovery to iterative module-by-module implementation (**Build → Observe → Evaluate → Refine → Integrate**). Do not treat `Proposed` ideas as `Confirmed` architecture, and do not present future capabilities as implemented.

Follow the confirmed technology baseline (`TypeScript`, `Node.js LTS`, `NestJS`, `Angular`, `PostgreSQL`, `Tree-sitter`, `Roslyn` for C#, `Git CLI`, `ripgrep`/indexed search, provider-independent AI adapter, `Docker`). Do not introduce `Deferred` technologies (`Rust`, `Go`, `Python`, `Redis`, dedicated message broker, graph database, microservices) or prematurely finalize `Open` choices (specific LLM provider/model, durable job-processing mechanism, scoring formula) without a documented reason and project-owner decision.

## 3. Do not silently expand scope

The current product discussion is focused on:

- Context discovery and assembly.
- Evidence-based PR evaluation.
- Explainable findings, scoring, and recommendations.

Foundational security controls (`SecurityModule`, secret redaction, Git path sanitization) were implemented in Phase 11, while enterprise compliance, external AI data-egress policies, and retention SLAs remain `Deferred` in `docs/04_DISCOVERY/OPEN_QUESTIONS.md`. Keep unrelated security changes out of scope for alignment milestones.

## 4. Make uncertainty explicit

When documenting or proposing something, label it as one of:

- Existing discussion / agreed principle.
- Proposal.
- Assumption.
- Open question.
- Decision required.

Do not turn an assumption into a project fact.

## 5. Evidence and traceability

When proposing a finding or product behavior, explain:

- What the system observes.
- What source supports it.
- What conclusion can reasonably be drawn.
- What remains unknown.
- Whether the conclusion is confirmed or only a potential concern.

## 6. Progress tracking

Update `docs/01_PROJECT_GOVERNANCE/PROGRESS.md` when a meaningful discussion, decision, research task, or implementation milestone is completed.

For each update:
- Record what was completed.
- Record decisions and their status.
- Record open questions.
- Record the next concrete step.
- Do not mark work complete merely because a proposal was written.

## 7. Ask before making foundational decisions

If a task requires choosing between materially different product directions or technical architectures and the choice has not been made, present the options and trade-offs rather than silently choosing one.

## 8. Implementation discipline & Product-Alignment rules

1. Always inspect existing implementation before changing code.
2. Consult `docs/PRODUCT_REALITY_REVIEW.md` and `docs/POST_A6_SYSTEM_PRODUCT_ACCEPTANCE_AUDIT.md` for known product gaps, and `docs/PRODUCT_ALIGNMENT_ROADMAP.md` for Milestones `A1`–`A6` and Post-A6 Stabilization (`S1`–`S6`).
3. Follow the active milestone and its acceptance criteria (`S2 — Feedback and Context Correctness` next; `Ready`, `Not Started`), and do **not** automatically start `S3`–`S6` after completing `S2`.
4. Preserve the existing architecture unless evidence justifies a change, and implement confirmed capabilities iteratively (**Build → Observe → Evaluate → Refine → Integrate**).
5. Never mark functionality verified without running appropriate tests and inspecting runtime outputs.
6. Strictly distinguish `Implemented and Verified`, `Implemented but Not Verified`, `Partially Implemented`, `Mocked / Placeholder`, and `Missing` capabilities.
7. Do not confuse dependency relationships with actual behavioral impact, and do not treat the absence of findings as proof of correctness.
8. Keep documentation (`PROGRESS.md`, roadmaps, engine design docs) synchronized with verified implementation changes. Do not implement deferred decisions without concrete evidence and explicit approval.
