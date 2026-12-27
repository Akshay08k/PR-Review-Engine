# Decision Engine

## 1. Purpose

The Decision Engine evaluates a PR using the change and the prepared context bundle delivered by the Context Engine. It should help a reviewer understand correctness, quality, test confidence, and risk, then provide an explainable recommendation.

The Decision Engine is responsible for evaluation and recommendation, not for managing context storage, batching, or cache invalidation.

Under the confirmed iterative development approach (**Build → Observe → Evaluate → Refine → Integrate**), the Decision Engine will be implemented in **TypeScript** using **NestJS** on **Node.js (LTS)** as part of the modular backend, using a **provider-independent AI adapter** for reasoned analysis alongside deterministic tools. Confirmed evaluation capabilities are implemented first, while unresolved scoring details remain open until practical evaluation provides useful evidence.

The exact scoring model is not yet decided.

## 2. Candidate evaluation dimensions

These dimensions were discussed as possible categories:

| Dimension | What it may evaluate |
|---|---|
| Technical Correctness | Build/compilation results, type issues, null handling, exceptions, static-analysis findings, technical correctness |
| Logic & Behavior | Incorrect conditions, control flow, edge cases, unintended behavior, consistency with surrounding code |
| Code Quality | Maintainability, complexity, duplication, architecture and separation of responsibilities |
| Test Confidence | Existing and new tests, relevant scenarios, execution results, gaps in coverage |
| Business Requirement Compliance | Whether implementation matches available requirements, acceptance criteria, specifications, or QA scenarios |
| Change Risk | Scope, affected components, dependencies, and potential impact of the change |

These are proposed dimensions only. Names, boundaries, overlap, weights, and calculation rules remain open.

## 3. Available evidence

Potential evidence includes:

- Compiler and build output.
- Test execution results.
- Static-analysis output.
- PR diff and source code.
- Repository patterns and related implementations.
- Database and API contracts.
- Linked requirements and work items.
- Documentation and QA scenarios.
- Git history.

Use deterministic tools for checks that can be reliably verified by tools. AI reasoning may help interpret code and context, but its conclusions should be traceable and treated according to their certainty.

## 4. Finding classification

The system should distinguish at least these conceptual cases:

### Confirmed finding
A problem supported by strong, direct evidence, such as a failing test or a demonstrable violation of a known constraint.

### Potential concern
A plausible issue where the available context does not establish that the behavior is definitely wrong.

### Not verifiable / insufficient context
The engine cannot determine the expected behavior or lacks the evidence needed to assess a criterion.

This classification is a proposed direction and needs a formal taxonomy later.

## 5. Example

Available code:

```csharp
if (supplier != null)
{
    CreatePurchaseOrder(supplier);
}
```

Available business requirement:

> Inactive suppliers must not be used to create purchase orders.

A review can identify that the code checks whether the supplier exists but does not check whether it is active. The finding can cite the requirement and changed code.

If the requirement is absent, the engine should not automatically declare a business defect. It may inspect surrounding code, tests, entities, and existing validation patterns. If those do not establish the expected behavior, it should report an appropriately qualified concern or state that the behavior could not be verified.

## 6. Missing context

Missing requirements must not automatically receive a zero score or be treated as a defect.

For example:

> Business requirement verification: Not evaluated. No linked requirement or acceptance criteria were available.

The engine can still evaluate technical correctness, code quality, tests, and other dimensions where evidence exists.

## 7. Score and recommendation

The discussion identified several possible approaches:

- Weighted category scores.
- Deductions based on findings and severity.
- A hybrid model where category evaluation informs a score, while critical findings can independently affect the recommendation.

The hybrid approach was considered promising, but **no approach has been finalized**.

A high score must not hide a critical issue. The final model should make serious blockers visible independently of any aggregate score.

## 8. Open questions

- What exactly should the score represent: code quality, merge safety, or a clearly defined combination?
- Which categories should be included?
- How should unevaluated categories affect the score?
- How should severity and confidence influence findings?
- How should duplicate or related findings be handled?
- What findings should block approval regardless of score?
- What thresholds, if any, should map scores to recommendations?
- How should AI-generated findings be validated?

Do not invent final weights, score thresholds, or approval rules.

---

## 9. Evaluation honesty, recommendation rules, and hybrid intelligence (`Product-Alignment Track — A1/A2/A4/A5 Verified`)

The `2026-12-25` Product Reality Review (`docs/PRODUCT_REALITY_REVIEW.md`) identified critical gaps in the original Phase 7 baseline (`scoring-model.ts`, `decision-engine.service.ts`), which have been resolved across **Milestones A1–A5** in `docs/PRODUCT_ALIGNMENT_ROADMAP.md` (`A1`–`A5` `Verified`):

### Evaluation honesty (`Verified — Milestone A1`)
- No evidence is **not** evidence of correctness.
- Unevaluated or pattern-only dimensions must not receive misleading `100/100` `evaluated` scores.
- Evaluation status (`evaluated`, `partially_evaluated`, `not_evaluated`) and numerical score are separate concepts.
- Evaluation coverage must explicitly record which deterministic checks (`build`, `typecheck`, `test`, `static_analysis`) and AI reasoning passes actually ran.

### Recommendation rules (`Preserved + Planned Refinements — Milestone A1 / A5`)
- Confirmed `critical` defects trigger `request_changes` via critical blocker override (`blockerOverrideApplied`).
- Confirmed `high`-severity defects can trigger `request_changes`.
- `potential_concern` must remain clearly distinguishable from `confirmed_finding`.
- Insufficient verification coverage must lead to `needs_review` when approval (`approve` / `approve_with_comments`) cannot be justified by actual executed checks or verified reasoning.
- Aggregate scores must never override critical blockers.

### Hybrid intelligence pipeline (`A2`, `A4`, `A5` Verified; `S1` Stabilization Next)
- **Deterministic checks** establish verifiable build, test, and static facts.
- **AI reasoning (`ChangeUnderstandingService` + `BehavioralReasoningService`)** synthesizes PR change understanding and runs multi-focus hypothesis-driven passes (`impl_security_data`, `caller_contract_tests`) over diffs, retrieved repository context, behavioral impact (`ImpactAnalysisReport`), and repository feedback precedent, returning `focusArea`, `suggestedFix`, and `verificationQuestion`.
- **Evidence verification (`FindingEvidenceVerifier` — Milestone `A5` Verified)** deterministically verifies file existence (`headCommitSha` / `baseCommitSha`), line bounds, whitespace-normalized snippets (`redactSecrets`), and indexed AST/Roslyn symbols before findings enter scoring or persistence, rejecting fabricated claims, downgrading weak matches, and promoting verified high-confidence `critical` blockers.
- **Finding consolidation & feedback isolation (`semanticDeduplicateFindings` + `extractRuleKey` — `A5` / `S2` Verified):** Consolidates overlapping deterministic and AI findings (including `det-tests-missing` paired with AI missing-test variants via shared `MISSING_TEST_PATTERN` while preserving AI `suggestedFix` and `verificationQuestion`) using semantic root-cause overlap (`areSemanticallyOverlapping`) so distinct findings within 3 lines stay separate. AI feedback rule keys are scoped as `ai:<passName>:<focusArea>:<category>`, legacy `'ai'` rows are excluded from actionable `noisyRules` recommendations, and legacy `'ai'` keys never silence unrelated rules.
- **Explicit risk-hypothesis resolution (`reconcileRiskHypothesisResolutions` — `S3` Verified):** Tracks every `AiChangeUnderstanding.riskHypotheses` item (`RH-1..N`) across reasoning passes and context rollover windows to an explicit resolution state (`confirmed`, `rejected_with_evidence`, `uncertain`, or `not_evaluated`) with independent `confidence`, `changedSymbols`, `impactedSymbols`, `impactedFiles`, verified `evidenceReferences`, `resultingFindingIds`, and `verificationQuestions`. Ungrounded claims downgrade to `uncertain`, and omitted hypotheses surface explicitly as `not_evaluated`.
- **Final recommendations** explain both supporting evidence and explicit verification limitations.

---

## 10. Post-A6 Stabilization Requirements (`S1`–`S3` `Verified` `2026-12-27`)

Following the `2026-12-27` audit (`docs/POST_A6_SYSTEM_PRODUCT_ACCEPTANCE_AUDIT.md`), **Milestone S1** is implemented and verified (`scoring-model.ts`, `decision-engine.service.ts`, `decision-engine.types.ts`, Angular `pr-review-dashboard`):

### Three Independent Evidence Categories (`Confirmed Principle / Verified S1`)
1. **Static evidence:** Source structure, symbols, references, deterministic diff rules, and code-level observations.
2. **Execution evidence:** Target repository build, typecheck, lint, test results, or trustworthy CI-provided results.
3. **Reasoning evidence:** AI-assisted behavioral analysis, risk hypotheses, and source-grounded explanations.

Categories must **never** substitute for one another: a clean build does not prove behavioral correctness; passing tests do not prove all changes are defect-free; an AI summary or hypothesis does not confirm a runtime defect; and an unexecuted test suite is never equivalent to a passing test suite.

### Independent Evaluation Coverage (`Verified — S1.1`)
`EvaluationCoverage` tracks `aiChangeSummary` (`ChangeUnderstandingService`) independently from `aiBehavioralReasoning` / `aiReasoning` (`BehavioralReasoningService`), alongside `aiEvidenceVerification`, `deterministicAnalysis`, `executionVerification`, and `evidenceCategories` (`static`, `execution`, `reasoning`). Summary AI success never increases behavioral reasoning coverage.

### Dimension Honesty, Approval Gate, AI Dimension Routing, and Secondary Score (`S1` & `S1 Scoring Integrity`)
- `logic_behavior`, `technical_correctness`, `code_quality`, and `test_confidence` receive `score: null` (`not_evaluated` / `partially_evaluated`) whenever their required execution evidence did not execute.
- **Test-suite existence vs. execution states (`S1 Hardening`):** Absence of test files in a context bundle does not prove a repository lacks a test suite. `EvaluationCoverage` represents test-suite discovery (`tests_identified`, `no_test_suite_positively_identified`, `no_test_suite_confirmed`) independently from execution state (`passed`, `failed`, `not_executed`, `not_attempted`, `infrastructure_unavailable`, `trusted_ci_passed`, `trusted_ci_failed`). `test_confidence` stays `not_evaluated` (`score: null`) when test existence is unknown or no tests ran, and `partially_evaluated` (`score: null`) when identified tests were not executed.
- **Confirmed blocker precedence & unresolved concerns:** Confirmed `critical` findings always trigger `request_changes` (`blockerOverrideApplied = true`) regardless of aggregate score (verified at `99`, `86`, and `40`). Unresolved `critical` **and** `high` `potential_concern` findings prevent auto-approval and route to `needs_review` rather than silently approving or being treated as confirmed blockers without evidence.
- **Deterministic AI dimension normalization (`S1 Scoring Integrity`, `resolveCanonicalAiDimension`):** Applied deterministically at the `BehavioralReasoningService`, `DecisionEngineService` (post-verification), and `scoreDecisionEvaluation` boundaries so the same underlying AI finding and evidence cannot swing aggregate scores (`>= 45%` weight) or evade scoring inside unevaluated `business_compliance`:
  - `not_verifiable` and deterministic findings preserve their assigned dimension.
  - `business_compliance` is preserved **only** when `contextQuality === 'rich'` (linked business specification/work-item context available).
  - Under non-`rich` context, findings with structured `focusArea` map canonically (`security_authorization` -> `technical_correctness`; `test_confidence` or missing-test gap -> `test_confidence`; `caller_contract_compatibility` -> `change_risk` for blast-radius scope or `logic_behavior` for contract compatibility; `data_integrity`/`logic_edge_cases` -> `code_quality` when matching style tokens, else `logic_behavior`). Findings without `focusArea` assigned to unsupported or non-`rich` `business_compliance` normalize deterministically via domain patterns without altering severity, confidence, evidence, or recommendation gates.
- **`business_compliance` insufficient-context rationale:** When `contextQuality !== 'rich'`, `business_compliance` remains `not_evaluated` (`score: null`). If actionable findings are assigned to `business_compliance`, the rationale explicitly states how many actionable concern(s) remain visible and still inform the primary recommendation—never claiming zero concerns exist or contradicting `needs_review`/`request_changes`.
- **Execution verification vs. approval eligibility:** `executionVerification` (`build || typecheck || test`, or trusted CI equivalents) means at least one compiled/static-execution or test check actually ran in the review environment. That flag only unlocks whether a partial numeric composite score may be published alongside `evaluatedWeightRatio >= 0.45` (so e.g. `test + AI + change_risk` exceeding `45%` weight may produce a numeric assessment). It does **not** weaken `sufficientForApproval`, which independently requires passing `test` execution (`passed` or `trusted_ci_passed`), clean static/build checks, and behavioral verification before unconditional approval (`AI + build` without test execution still routes to `needs_review`).
- **Composite score validity policy (`S1 Score Semantics Correction`, `2026-12-27`):** Numeric score averages only non-`null` weighted dimensions (missing/unevaluated dimensions remain `null` and are excluded, never converted to zero). An overall composite score is published (`scoreStatus: 'scored'`) **only** when both `evaluatedWeightRatio >= MINIMUM_SCORE_WEIGHT_THRESHOLD` (`0.45`, initial candidate subject to calibration once `S6` execution exists) **and** `executionVerification === true`. When insufficient evidence exists (for example, `10%` `change_risk` weight alone without execution checks), overall `score` is explicitly withheld as `null` (`scoreStatus: 'not_scored'`) with `unscoredReason`, `evaluatedWeightRatio`, `minimumWeightThreshold`, and `recommendation` gates continuing to operate independently using findings and raw dimension checks. Historical `pr_reviews` records retain their original integer scores (`scoreSummary.scoreStatus` absent) and remain distinguishable from new `'scored'` and `'not_scored'` records (migration `010_nullable_unscored_reviews.sql`). Individual evaluated dimensions (`change_risk: 40/100`) and findings remain separately visible without letting `change_risk` alone masquerade as an overall PR code-quality score.
