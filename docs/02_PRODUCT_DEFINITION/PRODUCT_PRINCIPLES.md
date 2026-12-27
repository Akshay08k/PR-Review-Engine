# Product Principles

These principles capture the direction agreed or strongly established during product discussions. They should guide future proposals unless explicitly revised.

## 1. Review the PR with the context that exists

A PR may have a detailed description, linked work item, tests, and documentation—or very little beyond the diff. The engine must still perform useful analysis with the available information.

## 2. Context is discovered, not only supplied

Developers should not have to manually identify every related file or attach every relevant document. The engine should begin with the PR and discover relevant context where supported.

## 3. Missing context is not automatically a defect

If no business requirement is available, business compliance should be reported as not independently verifiable—not assigned a failing score by default.

## 4. Separate facts, inferences, and unknowns

The system should make clear whether a conclusion comes from explicit requirements, source code, tests, repository patterns, or an inference. Uncertain observations must not be presented as confirmed defects.

## 5. Findings need evidence

A finding should explain what is wrong or potentially wrong, why it matters, and what evidence supports it. Where possible, evidence should point to relevant files, lines, tests, requirements, schemas, or history.

## 6. Use deterministic evidence where appropriate

Compilation, test execution, static analysis, and other machine-verifiable checks should use suitable tools rather than asking an LLM to guess their results. The exact toolchain is undecided.

## 7. Distinguish actual defects from potential concerns

When expected behavior cannot be established, report a concern or an unanswered question rather than claiming a definite business defect.

## 8. Do not collect everything indiscriminately

Context discovery should be relevant to the changed code and review question. The engine should not assume that the entire repository or every connected source must be ingested for every PR.

## 9. The score must not hide critical findings

A high aggregate score should not neutralize a critical defect. The final decision model must account for blockers independently or otherwise ensure they cannot be averaged away. The exact mechanism is open.

## 10. The product must be more than an LLM API wrapper

The product value should come from context discovery, evidence gathering, evaluation orchestration, validation, explainability, and decision support—not merely sending a prompt to a model.

## 11. Context must be commit-specific

PR-specific context must be tied to an exact commit. A new commit must not silently reuse a previous commit's PR-specific context.

## 12. Reuse must not compromise freshness

Reusable structural context may be shared across reviews only when its identity and freshness are validated; invalid or stale entries must be refreshed.

## 13. Large workloads must be manageable

The system must not assume every PR requires the same context or processing resources, or fits in a single operation. Large PRs must be broken into manageable processing units.

## 14. Context processing must not depend on one AI context window

Context preparation must be able to continue across capacity limits without losing access to original evidence and structured intermediate results.

## 15. Context lifecycle must be independently managed

Temporary PR context, reusable structural cache, and persisted historical context serve different purposes and must have independent retention and cleanup lifecycles.

## 16. Repository intelligence is a shared foundation

Repository Intelligence is a reusable, source-code-first foundation shared across consumers such as Impact Analysis and the Context Engine, rather than duplicated per module.

## 17. Build, observe, and refine iteratively

Confirmed capabilities are implemented and verified module by module (**Build → Observe → Evaluate → Refine → Integrate**). Deferred architectural details are resolved when practical implementation exposes a genuine need.

## 18. Modular, language-agnostic analysis with specialized analyzers

Build the application backend in a primary language (`TypeScript` with `NestJS` on `Node.js LTS`) using a modular architecture, while keeping Repository Intelligence language-agnostic—combining common syntax-level parsing (`Tree-sitter`) with specialized semantic analyzers (such as `Roslyn` for C#) where deeper semantic understanding is needed.

## 19. Evidence over assumptions

Evaluation dimensions and findings must reflect checks and reasoning that actually ran. Absence of findings without executed verification must not be reported as verified correctness.

## 20. Uncertainty over false confidence

When verification coverage or behavioral context is incomplete, the engine must surface `not_evaluated` / `partially_evaluated` status and recommend human review (`needs_review`) rather than issuing optimistic high scores or approvals. Likewise, when evaluated rubric weight or execution verification is insufficient to form a valid aggregate score (such as only structural `change_risk` without execution checks), the overall score must explicitly report `Not scored` rather than presenting partial risk weight as overall code quality. Actionable AI findings must also be deterministically routed to canonical evaluated dimensions rather than hidden inside unevaluated `business_compliance`, and any unevaluated dimension carrying actionable findings must report them transparently instead of claiming zero concerns.

## 21. Behavioral impact over dependency proximity

Impact analysis must distinguish structural/identifier references from genuine behavioral break risk so reviewers focus on real exposure rather than dependency counts.

## 22. Verified findings over unsupported AI opinions

AI-generated findings must be deterministically validated against actual repository files, lines, and symbols before influencing scores or recommendations.

## 23. Human accountability over automated approval

The engine assists human decision-making and escalates unverified changes or critical blockers rather than approving changes automatically without adequate proof.

## 24. Meaningful review outcomes over technical statistics

Summaries, impact views, and recommendations must explain what changed, why it matters, and what action the developer should take rather than exposing raw file or reference counters alone.
