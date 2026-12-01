# Project Progress

> This file is the project status source of truth. Update it as discussions produce decisions and as work is completed.

## Current status

**Stage:** Product discovery  
**Overall state:** Initial product direction documented  
**Implementation status:** Not started / not specified  
**Last updated:** 2026-12-01

## Progress summary

| Area | Status | Notes |
|---|---|---|
| Problem identification | Discussed | PR reviews require manual context gathering and reviewer effort; review quality can vary |
| Product vision | Discussed | Evidence-based PR decision support, not merely LLM-generated comments |
| Context Engine | Proposed direction documented | Candidate sources, Hybrid Ephemeral-First 3-layer Context Management, large-PR batching/rollover, failure recovery, and retention proposals documented |
| Decision Engine | Initial direction documented | Candidate evaluation dimensions and evidence principles identified |
| Scoring model | Open | Weighted, defect-driven, or hybrid model not finalized |
| Context retrieval design | Open | Relevance selection, traversal, ranking, and context limits not defined |
| Technology stack | Deferred | To be decided later |
| Security and permissions | Deferred | Explicitly postponed for a separate discussion |
| Implementation framework | Deferred | To be decided later |
| Prototype | Not started | No implementation milestone recorded |

## Discussed principles

- The PR should be the starting point for context discovery.
- PR descriptions and linked work items are useful but optional.
- The engine should still review PRs with limited or minimal context.
- Missing business requirements should not automatically count as a defect or a failing score.
- The engine should distinguish confirmed findings, potential concerns, and unverifiable behavior.
- Findings should be supported by evidence.
- Deterministic checks should be used where appropriate.
- Critical findings must not be hidden by a high aggregate score.
- The product should provide value beyond a single LLM API call.
- PR-specific context must be tied to an exact commit.
- Reusable context must be validated for identity and freshness before reuse.
- Large workloads must be broken into manageable units and must not depend on a single AI context window.
- Temporary PR sessions, reusable structural cache, and historical context must have independently managed lifecycles.

## Completed documentation

- [x] Initial project overview recorded.
- [x] Problem and proposed solution documented.
- [x] Context source inventory recorded.
- [x] Context Engine initial direction documented.
- [x] Decision Engine initial direction documented.
- [x] Product principles recorded.
- [x] Open questions and deferred decisions recorded.
- [x] Agent guidance created.

## Decisions not yet made

- Final evaluation categories and their definitions.
- Scoring formula, weights, thresholds, and recommendation states.
- Minimum viable context sources.
- Context discovery and relevance-ranking approach.
- Dynamic batch sizing, file grouping, context rollover, cache invalidation, checkpoint storage, failure classification, and per-layer retention details.
- AI versus deterministic analysis boundaries.
- Finding validation strategy.
- Technology stack and implementation framework.
- Security, permissions, and compliance design.

## Suggested next discussion sequence

These are suggested discussion steps, not commitments to implementation:

1. Define what the PR score is intended to communicate.
2. Finalize evaluation dimensions and how missing context is represented.
3. Define finding types, severity, confidence, and evidence requirements.
4. Define the first Context Engine discovery workflow from a PR diff.
5. Identify the smallest useful prototype scope.
6. Only then compare technology and implementation approaches.

## Update log

### 2026-12-01 — Context Management discovery update

- **Discussed:** Context Management architecture, large PR processing (including 400+ file PRs), context rollover, failure handling and recovery, retention/cleanup policies, and the boundary between Context Engine and Decision Engine.
- **Decided:** None (architectural and operational directions remain `Proposed` or `Open` in discovery; guiding principles were added to `PRODUCT_PRINCIPLES.md`).
- **Proposed:**
  - *Architectural direction:* Hybrid Context Management with an Ephemeral-First approach across three independent layers (`PR Context Session`, `Reusable Context Cache`, `Context History`).
  - *Large-PR & capacity handling:* Batch-Based Context Processing and Context Rollover (preserving original evidence and intermediate results rather than relying solely on summaries).
  - *Failure handling:* Configurable retries, retryable vs. permanent failure distinction, checkpoint avoidance of duplicate work, and graceful failure messaging.
  - *Initial default:* 7-day default retention for temporary `PR Context Session` data with automated scheduled cleanup.
  - *Future consideration:* Configurable retention windows that may vary by subscription plan.
- **Open:** Dynamic batch sizing, related-file grouping, context rollover preservation details, cache identity/invalidation, checkpoint storage, failure classification, and detailed per-layer retention policies (recorded in `04_DISCOVERY/OPEN_QUESTIONS.md`).
- **Next:** Define the minimum viable context sources and the first Context Engine discovery workflow from a PR diff, and decide whether to un-defer security and permissions discovery.

### 2026-11-25 — Initial documentation baseline

- Captured the problem statement and product vision from discussion.
- Recorded Context Engine and Decision Engine as the two initial pillars.
- Documented candidate context sources.
- Recorded principles for missing context, evidence, and uncertainty.
- Kept scoring, technology, framework, and security decisions open or deferred.

## How to update this file

For each meaningful project session, add a dated entry containing:

- **Discussed:** what topic was explored.
- **Decided:** only explicit decisions; otherwise write `None`.
- **Proposed:** useful ideas not yet accepted.
- **Open:** questions still unresolved.
- **Next:** one concrete next step.

Change the status table only when the status genuinely changes. Do not mark a topic complete simply because it has been discussed.
