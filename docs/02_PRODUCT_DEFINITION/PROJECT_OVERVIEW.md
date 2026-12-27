# Project Overview

## 1. Product vision

The PR Review Engine is intended to help human reviewers make faster, more consistent, evidence-based decisions about Pull Requests.

It is not intended to be merely an LLM prompt that receives a diff and returns review comments, nor a Git diff analyzer that merely lists changed files and displays dependency counts. The product direction is to understand the meaning of code changes in the context of the surrounding software system, investigate their behavioral consequences, evaluate deterministic and reasoned evidence, identify and validate potential defects, and explain defensible review decisions.

The engine should assist reviewers. It should not present uncertain AI conclusions as facts or silently replace human accountability.

## 2. Problem statement

Reviewing a PR often requires a reviewer to perform several separate tasks:

- Understand what changed and why.
- Explore the affected code and its dependencies.
- Find related implementations and existing behavior.
- Inspect tests and determine what they cover.
- Locate work items, acceptance criteria, specifications, or other business context when available.
- Consider database and API implications.
- Identify defects, regressions, and risks.
- Decide whether the PR is ready, needs further review, or requires changes.

Relevant information is often scattered across the repository, version-control history, work-management tools, tests, schemas, and documentation. Reviewers manually connect these sources, and review quality can depend heavily on individual experience and familiarity with the system.

A further problem is inconsistent PR context. Some developers provide detailed descriptions and linked work items; others provide only a short title, commit message, or code changes. A useful review process cannot assume every PR is perfectly documented.

Technical correctness also does not guarantee business correctness. Code can compile and pass tests while still implementing the wrong business behavior.

## 3. Proposed product response

The product should:

1. Start from the PR and identify what changed.
2. Discover relevant context from available sources.
3. Distinguish explicit facts, inferred context, and unknowns.
4. Evaluate the change using suitable deterministic checks and context-aware AI reasoning grounded in source evidence.
5. Validate findings against actual source code and record supporting evidence.
6. Produce an explainable assessment, actionable review guidance, and defensible recommendation.
7. Communicate review limitations and unverified dimensions transparently when context or evidence is missing.

> **Product Reality, Acceptance Audit & Stabilization:** For the `2026-12-25` baseline audit, `2026-12-27` Post-A6 acceptance audit, and active alignment/stabilization milestones (`A1`–`A6` and `S1`–`S6`), see `docs/PRODUCT_REALITY_REVIEW.md`, `docs/POST_A6_SYSTEM_PRODUCT_ACCEPTANCE_AUDIT.md`, and `docs/PRODUCT_ALIGNMENT_ROADMAP.md`.

## 4. Core product pillars

### Repository Intelligence

A shared, reusable, source-code-first foundation—not built exclusively for Impact Analysis. It progressively analyzes file structures, symbols, imports, references, dependencies, data interactions, and execution paths via incremental indexing, without prematurely committing to a particular graph database or unnecessarily deep analysis strategy.

### Context Engine

Gathers, organizes, prepares, manages, and delivers the relevant information needed to understand a PR in its application context, without evaluating whether the PR is correct or incorrect. It follows a PR diff-first approach and retrieves relevant context rather than loading the entire codebase.

The proposed Context Management direction uses a **Hybrid Context Management with an Ephemeral-First approach** organized into three independently managed layers (distinct from persistent Repository Intelligence):
- **PR Context Session:** commit-specific temporary context and intermediate results for a single review.
- **Reusable Context Cache:** validated structural information selectively reused across reviews.
- **Context History:** persisted historical PRs, review discussions, and changes retrieved as historical evidence when relevant.

### Impact Analysis

Consumes **Repository Intelligence** rather than owning a separate repository model. It uses available source-level relationships to identify potentially affected code, refining impact identification, ranking, and retrieval as implementation provides evidence.

### Decision Engine

Evaluates the PR using the prepared context bundle and available evidence, identifies evidence-backed findings and risks, and produces a score and explainable recommendation. Confirmed evaluation capabilities are implemented first, while unresolved scoring details remain open until practical evaluation provides evidence.

These are conceptual product components with distinct module boundaries. Their detailed internal implementations are refined iteratively.

## 5. Intended outcome

A reviewer should be able to understand:

- What the PR changes.
- What relevant context was found.
- What was checked.
- What findings were identified and why.
- What could not be verified.
- How confident the assessment is.
- What action is recommended.

## 6. Non-goals at this stage

The following are not currently defined as part of the initial product scope:

- Automatically fixing code.
- Automatically approving or merging PRs.
- A finalized dashboard or analytics product.
- A finalized security and permissions architecture.
- A specific LLM provider or model.
- A finalized scoring formula or threshold system.

## 7. Confirmed development approach

Rather than attempting to finalize every architectural detail before coding, the project follows an iterative **Build → Observe → Evaluate → Refine → Integrate** approach:

1. Implement architectural decisions that are already confirmed.
2. Develop and test the system module by module.
3. Inspect actual runtime behavior and generated outputs.
4. Identify missing functionality, unnecessary complexity, inefficiencies, and architectural gaps.
5. Refine implementations based on evidence and integrate verified modules.
6. Make additional architectural decisions when implementation exposes a genuine need for them.

## 8. Technology architecture baseline

The product uses a modular **TypeScript** backend using **NestJS** on **Node.js (LTS)**, packaged with **Docker**, paired with an **Angular** frontend and **PostgreSQL** as the primary database:

- **Modular backend & worker separation:** Begins as a modular backend rather than microservices, with API and background worker responsibilities logically separated. PR reviews are initiated through an on-demand processing workflow, with durable PostgreSQL-backed job processing evaluated first.
- **Repository Intelligence (shared foundation):** Maintains reusable, incrementally updated repository indexes in PostgreSQL (using relational storage and graph-like relationship traversal initially). Uses **Tree-sitter** for common syntax-level parsing across languages, **Roslyn** for deeper C# semantic analysis, **Git CLI** for repository operations, and **ripgrep** and indexed search for repository text search. The TypeScript backend does not limit supported repository languages.
- **Context Engine & Impact Analysis:** Consume Repository Intelligence; Context Engine selects and assembles relevant context bundles while keeping persistent repository knowledge separate from temporary PR context and reusable context cache.
- **Decision Engine:** Evaluates changes, validates deterministic and reasoned evidence, produces findings and PR scores, and integrates with LLMs through a **provider-independent AI adapter**.

Deferred technologies (`Rust`, `Go`, `Python`, `Redis`, dedicated message brokers, graph databases, and microservices) are intentionally postponed until workload or architectural evidence justifies them.
