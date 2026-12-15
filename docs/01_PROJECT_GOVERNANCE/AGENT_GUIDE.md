# Guide for AI Agents and Contributors

## 1. Read before acting

Before proposing changes or implementation:

1. Read `README.md`.
2. Read `docs/02_PRODUCT_DEFINITION/PROJECT_OVERVIEW.md`.
3. Read `docs/02_PRODUCT_DEFINITION/PRODUCT_PRINCIPLES.md`.
4. Read the relevant engine document (`docs/03_ENGINE_DESIGN/CONTEXT_ENGINE.md`, `docs/03_ENGINE_DESIGN/DECISION_ENGINE.md`).
5. Read `docs/04_DISCOVERY/OPEN_QUESTIONS.md`.
6. Read the latest `docs/01_PROJECT_GOVERNANCE/PROGRESS.md`.

## 2. Preserve iterative implementation & decision discipline

This project has shifted from initial discovery to iterative module-by-module implementation (**Build → Observe → Evaluate → Refine → Integrate**). Do not treat `Proposed` ideas as `Confirmed` architecture, and do not present future capabilities as implemented.

Follow the confirmed technology baseline (`TypeScript`, `Node.js LTS`, `NestJS`, `Angular`, `PostgreSQL`, `Tree-sitter`, `Roslyn` for C#, `Git CLI`, `ripgrep`/indexed search, provider-independent AI adapter, `Docker`). Do not introduce `Deferred` technologies (`Rust`, `Go`, `Python`, `Redis`, dedicated message broker, graph database, microservices) or prematurely finalize `Open` choices (specific LLM provider/model, durable job-processing mechanism, scoring formula) without a documented reason and project-owner decision.

## 3. Do not silently expand scope

The current product discussion is focused on:

- Context discovery and assembly.
- Evidence-based PR evaluation.
- Explainable findings, scoring, and recommendations.

Security and permissions architecture has been deferred. Do not make it the focus of unrelated work, but do not imply that it has been solved.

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

## 8. Implementation readiness

Implement confirmed modules iteratively one module at a time (`Build → Observe → Evaluate → Refine → Integrate`), testing each module independently and inspecting actual runtime outputs before integrating. Do not implement deferred decisions without a concrete need exposed by implementation and explicit direction from the project owner.
