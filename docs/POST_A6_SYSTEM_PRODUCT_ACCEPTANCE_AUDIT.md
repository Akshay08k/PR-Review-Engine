# Post-A6 System and Product Acceptance Audit

Date: 2026-12-27  
Commit: dd2b38d (branch: master)  
Benchmark: HRMS PR #1 (commit 9cf971834dd5850dcfc1c2fd5ea8a45097614bb2, Made Resignation Dynamic)

## 1. Executive Summary

After Milestones A1 through A6, the PR Review Engine has moved beyond a deterministic diff regex scanner into a working AI-assisted review workflow. On HRMS PR #1, it now returns 81/100 needs_review instead of the earlier 91/100 approve_with_comments, generates a real technical walkthrough, filters generic symbol noise, and verifies AI citations against Git source files.

However, the answer to the central acceptance question is still Partially / Not Yet. A developer cannot rely on the engine without repeating parts of the review because:
1. No build, typecheck, lint, or automated tests execute against target PR repositories (all toolchain checks remain false unless supplied externally).
2. Numeric scoring remains misleading: HRMS PR #1 still scores 81/100 with zero tests, zero builds, and an unverified RBAC change; logic_behavior is marked Evaluated 100/100 whenever AI runs even if behavioral reasoning found nothing or failed; and untested test_confidence scores 80/100.
3. Non-deterministic LLM variance caused earlier findings on ResignationRepository ordering and Resignation.tsx date handling to disappear in the latest persisted run, while AI repeated the deterministic missing-test finding.
4. Feedback calibration has a critical rule-key bug: extractRuleKey extracts "ai" for every AI finding, meaning 3 rejections can suppress or downgrade all non-critical AI findings across an entire repository.
5. Re-running a review reuses a stale ContextEngine session bundle without refreshing context history, contract search queries the local working tree instead of headCommitSha, Roslyn is missing from the Docker image, and interactive Chrome E2E verification could not run due to disabled host remote debugging.

Overall verdicts:
- Technical functionality: Functioning.
- Product acceptance: Not yet accepted for autonomous merge reliance.
- Controlled external testing: Conditionally ready only after fixing P0 scoring, rule-key, context staleness, and Chrome UI checks.
- Production deployment: Not ready (auth disabled by default, open CORS, unset webhook secret and ALLOWED_REPO_ROOTS, no Phase 12/13 hardening).

## 2. Audit Scope and Environment

This was a strictly read-only audit on clean master commit dd2b38d using Node v22.12.0 and running Docker containers (pr-review-postgres with migrations 001-009, pr-review-api, pr-review-worker polling every 3s, and pr-review-frontend Nginx on port 4200). Configured .env keys included AI_PROVIDER, AI_BASE_URL, AI_API_KEY, AI_MODEL, and SECURITY_AUTH_REQUIRED; ALLOWED_REPO_ROOTS and GITHUB_WEBHOOK_SECRET were unset. No application code, database rows, migrations, dependencies, or existing docs were modified.

## 3. Documents Inspected and Contradictions

All 12 project documents were read: AGENTS.md, README.md, AGENT_GUIDE.md, PROGRESS.md, PROJECT_OVERVIEW.md, PRODUCT_PRINCIPLES.md, DEVELOPMENT_ROADMAP.md, PRODUCT_REALITY_REVIEW.md, PRODUCT_ALIGNMENT_ROADMAP.md, CONTEXT_ENGINE.md, DECISION_ENGINE.md, and OPEN_QUESTIONS.md.

Contradictions between documentation and code:
- AGENT_GUIDE.md line 77 still states A1 is next and Not Started, contradicting A1-A6 progress in AGENTS.md and PROGRESS.md.
- OPEN_QUESTIONS.md still lists "None yet" under implementation and marks recommendation thresholds, AI validation strategy, tenant isolation, and secret handling as Deferred even though Phase 7, Phase 11, A1, and A5 implemented them.
- README.md and PROGRESS.md treat Roslyn C# semantic analysis as verified, whereas app/backend/Dockerfile installs only git and ripgrep without .NET 8 or RoslynAnalyzer.dll, leaving Docker C# analysis syntactic via Tree-sitter.
- CONTEXT_ENGINE.md marks A3 target context as verified, yet rich context quality is unreachable, ripgrep searches the working tree, and re-runs reuse completed context sessions.

## 4. Actual Architecture and 17-Stage Pipeline

1. Repository and PR identification (pr-integration.service.ts): Resolves base/head commits via Git CLI and stores pull_requests and pr_revisions. Webhook matching scans repositories across all tenants without tenant filtering.
2. Git diff extraction (git.service.ts, diff-parser.ts): Extracts unified-3 diffs between base and head commits.
3. Changed-file and symbol mapping (pr-symbol-mapper.ts): Maps hunk line ranges to indexed symbols, still storing generic names such as Status or ToDto.
4. Repository intelligence retrieval (repository-knowledge.service.ts, roslyn.analyzer.ts, knowledge.repository.ts): Incrementally indexes tracked files via content_hash reuse using Tree-sitter in Docker; C# semantic imports/using resolution is inactive in Docker.
5. Context assembly (context-engine.service.ts, context-slicer.ts, context-budget.ts): Produces hunk-centered slices, call-site windows, route/DTO contract matches, related tests, PR metadata, and history into a 24,000-token bundle with checkpoints and rollover metadata. Gaps: completed sessions are returned verbatim on re-run without refreshing history; contract ripgrep runs against the working tree instead of headCommitSha; assessContextQuality can never return rich.
6. Semantic change understanding (change-understanding.service.ts): Runs structured multi-batch AI summaries, intent alignment, modified contracts, walkthrough changes, and risk hypotheses, degrading cleanly if AI fails.
7. Impact analysis (impact-analysis.service.ts, impact-ranker.ts): Combines filtered symbol callers with depth-2 reverse-import traversal. Generic identifier filtering cut HRMS impact from 27 files to 10, though shared UI components like StatusChip.tsx still pull sibling screens into high impact by import count.
8. Deterministic analysis (deterministic-evaluator.ts): Checks external deterministicChecks[], 5 added-line regexes (secrets, eval, empty catch, console.log, TODO), missing test files, and missing business requirements. Real build/typecheck/lint/test runners are never executed by the engine.
9. AI behavioral reasoning (behavioral-reasoning.service.ts): Runs two focused passes per rollover window (impl_security_data and caller_contract_tests) using change understanding, impact report, and recent feedback notes, returning suggestedFix and verificationQuestion.
10. Evidence verification (finding-evidence-verifier.service.ts): Verifies file existence via Git readFileAtRevision (with baseCommitSha fallback for deletions), line bounds, normalized snippets with secret redaction, and file symbols via findSymbolsInFile, rejecting fabricated claims and promoting verified high-confidence criticals.
11. Finding consolidation and feedback calibration (decision-engine.service.ts): semanticDeduplicateFindings merges near-line AI findings but fails to merge AI missing-test findings with det-tests-missing because det-tests-missing lacks a startLine. applyCalibrations runs extractRuleKey, which collapses all AI finding IDs into "ai".
12. Evaluation coverage (scoring-model.ts): Computes coverage booleans. Because aiUsed combines understandingRes.aiUsed OR findingsRes.aiUsed, behavioral failure after summary success still sets aiReasoning to true.
13. Score and recommendation (scoring-model.ts): Weighted average over active dimensions plus critical confirmed blocker override and verification gate.
14. Review orchestration and async jobs (review-orchestrator.service.ts, review-worker.runner.ts, jobs.repository.ts): Enqueues durable Postgres jobs claimed via FOR UPDATE SKIP LOCKED and polled every 3s by backend-worker.
15. Persistence and history (review-workflow.repository.ts): Upserts pr_reviews per pr_revision_id (overwriting prior runs instead of keeping run history) and logs a context_history note.
16. Frontend presentation (repository-dashboard, pr-review-dashboard): Polls async jobs cleanly and displays rationale, walkthrough, grouped dimensions, impact lanes, findings, and feedback actions.
17. Feedback and learning (feedback-learning.service.ts): Records accepted, rejected, and corrected actions, feeds recent comments to AI, and builds calibration rules (affected by the "ai" rule-key bug).

## 5. A1-A6 Acceptance Assessment

- A1 Epistemic Honesty and Graceful Degradation: Partially Verified. Insufficient checks block approval (needs_review), AI outages preserve deterministic findings (decision-engine.spec.ts), and business_compliance stays not_evaluated. However, logic_behavior marks Evaluated 100/100 whenever aiUsed is true, and untested test_confidence still receives 80/100.
- A2 AI-Powered Change Understanding: Verified. Synthesizes accurate technical summaries, intent alignment, modified contracts, walkthrough items, and risk hypotheses on HRMS PR #1 (run 706e770f) and passes unit tests.
- A3 High-Signal Context Assembly: Partially Verified. Hunk slicing, contract lookup, multi-batch partitioning, and impact filtering work well on HRMS PR #1 (impact dropped from 27 to 10 files). Gaps: stale session reuse on re-runs, working-tree ripgrep search instead of headCommitSha, unreachable rich tier, and no live 400-file stress test.
- A4 Deep Behavioral Reasoning and Suggested Fixes: Partially Verified. Multi-focus prompts generate grounded fixes and verification questions (unit tests and live HRMS runs). Gaps: duplicate missing-test findings and cross-run LLM variance dropping earlier ResignationRepository/Resignation.tsx catches on the latest run.
- A5 Evidence Verification and Confidence Calibration: Verified (unit adversarial suite + live HRMS verification; Postgres integration suite verified pre-A6 before this read-only audit). Rejects out-of-bounds lines, fake snippets, and nonexistent symbols, and accurately downgraded HRMS line-1 namespace offset in run 706e770f. Note: validates source location existence rather than proving runtime causality.
- A6 Reviewer Experience and Asynchronous Workflow: Partially Verified. Async enqueue/poll workflow, rationale, walkthrough, grouped dimensions, risk impact lanes, and feedback controls pass Karma (3/3) and live Docker worker execution (job 63788e22). Interactive Chrome E2E failed to connect (DevToolsActivePort ENOENT).

## 6. Merge Decision Quality Assessment

- Recommendation rules: request_changes (confirmed critical/high or score < 60) and needs_review (critical potential concern, insufficient coverage, or score < 80) work well as safety gates. However, approve and approve_with_comments unlock whenever aiReasoning && (build || typecheck || test), meaning AI plus a build check without any automated tests can approve a PR.
- Critical findings: Confirmed critical findings override high scores cleanly, and critical potential concerns trigger needs_review rather than false rejection. Still, a single critical blocker only lowers a dimension by 50 points (~12.5 overall), allowing an 87/100 score alongside Request Changes.
- Score meaning (why HRMS PR #1 scored 81/100): In run 706e770f, technical_correctness scored 80 (weight 0.25), logic_behavior scored 100 Evaluated (weight 0.20), code_quality scored 100 (weight 0.15), test_confidence scored 80 despite zero tests existing or running (weight 0.20), business_compliance was excluded (null), and change_risk scored 20 (weight 0.10), averaging to 73 / 0.90 = 81/100. Two PRs with radically different risk can receive nearly identical scores. The numeric score should become secondary to the recommendation and coverage gate.

## 7. HRMS PR #1 Benchmark Results (2026-12-25 vs 2026-12-27)

Inspecting actual git diffs in D:\Projects\HRMS at 9cf971834d confirmed RBAC expansion (Manager to Manager,HR,Admin; Hr to HR,Admin), ResignationsController.cs line 82 managerId = EmployeeId > 0 ? EmployeeId : UserId fallback, ResignationMapper fallback strings, and ResignationRepository.GetByIdAsync lacking .Include(r => r.Employee).

Comparison against persisted run 706e770f (job 63788e22):
- Score and decision improved from 91/100 approve_with_comments (AI off) to 81/100 needs_review (AI on).
- Change understanding replaced the raw title with an accurate summary of C# RBAC/DTO/Repository and React API integration changes.
- Findings identified two real ResignationsController.cs issues (line 82 UserId fallback for HR/Admin and line 74 RBAC mismatch with team filtering) plus ResignationMapper.cs line 13 null-employee masking, all with exact source citations and verification questions.
- Impact dropped from 27 noisy files to 10 relevant C# handlers and React StatusChip/App consumers.
- Regressions/gaps observed: the latest run missed the ResignationRepository tie-breaker/GetByIdAsync Include and Resignation.tsx date bug caught in an earlier run, while duplicating det-tests-missing with a downgraded AI test finding.

## 8. Frontend Product Experience Assessment

Evaluated via Angular source code, ChromeHeadless Karma (3/3), and HTTP check on port 4200 (main-YYA7PAQI.js, 200 OK).

Strengths: Non-blocking async job polling banners across both dashboards, Recommendation Rationale directly below the header, Semantic Change Summary and Walkthrough, visual separation of Verified / Partially Verified / Unverified dimensions, risk-focused impact lanes, and grounded finding cards with snippets, fixes, questions, and feedback actions.

Remaining UX gaps:
- Review detail header shows commit SHA and revision UUID instead of PR number, title, and branches.
- No inline diff hunk viewer for changed files, forcing manual Git inspection for surrounding context.
- Large 81/100 score badge draws green visual approval on untested PRs.
- Interactive Chrome rendering and click-through remain unverified.

## 9. Architecture and Future GitHub Integration Readiness

Domain engines cleanly return UI-agnostic TypeScript models, durable Postgres jobs decouple execution from HTTP requests, GitHubProviderAdapter parses and HMAC-verifies PR webhooks, and findings include file/line/fix metadata suitable for PR comments.

Remaining coupling to fix before external GitHub App integration:
- ContextEngineService.searchText runs ripgrep on the local repository working tree instead of commit objects, which breaks concurrent multi-PR branch evaluation.
- PrIntegrationService.handleWebhook looks up repositories globally without tenant scoping, and skips HMAC signature checks when GITHUB_WEBHOOK_SECRET is unset.
- pr_reviews overwrites prior review runs on the same revision.

## 10. Quality, Security, and Reliability Assessment

Read-only automated checks executed in this audit passed: backend tsc --noEmit, eslint, 11 non-integration Jest suites (40 passed), pr-integration.spec.ts (2 passed), and frontend Karma ChromeHeadless (3/3). Note that the 9 PostgreSQL/Git integration suites were not re-run to avoid modifying live DB/worker state (they passed pre-A6 at 21/21 suites, 51 tests).

Key operational and security risks:
- SECURITY_AUTH_REQUIRED defaults to false, ALLOWED_REPO_ROOTS and GITHUB_WEBHOOK_SECRET are unset in .env, CORS allows all origins, and Angular does not send API auth headers.
- extractRuleKey("ai:...") returns "ai" globally, allowing feedback calibration to mute all non-critical AI findings per repo.
- OpenAiCompatibleAdapter uses a single 30s fetch without transient 429/503 retry/backoff, and multi-batch rollover on 400+ file PRs has not been stress-tested live.
- RoslynAnalyzer is not installed in the Docker backend image.

## 11. Final Capability Scorecard

- PR change understanding: Verified (A2 summary/contracts/walkthrough verified in unit tests and live HRMS PR #1).
- Behavioral reasoning: Partially Verified (strong multi-focus findings, but LLM run variance and duplicate test findings remain).
- Context quality: Partially Verified (hunk/contract slicing works; stale session reuse, working-tree ripgrep, and unreachable rich tier remain).
- Impact analysis: Partially Verified (generic identifier collision fixed 27 to 10; shared UI imports and missing Docker Roslyn remain).
- Deterministic verification: Partially Implemented (diff regex rules work; target repo build/typecheck/lint/test execution is missing).
- AI reasoning: Verified with caveats (working Gemini OpenAI-compatible integration; lacks adapter retry/backoff).
- Evidence verification: Verified (unit adversarial suite + live HRMS 3 verified / 1 downgraded).
- Finding quality: Partially Verified (grounded fixes and questions; duplicate missing-test findings and global "ai" rule-key hazard).
- Decision accuracy: Partially Verified (needs_review protects unverified PRs; build+AI without tests still permits approval).
- Scoring honesty: Partially Implemented (not_evaluated and partially_evaluated flags exist; logic_behavior 100/100 and untested test_confidence 80/100 distort scores).
- Graceful degradation: Verified (deterministic findings survive AI failures; aiUsed needs split between summary and reasoning).
- Reviewer experience: Partially Verified (rationale, walkthrough, async UI built; lacks PR title header, diff viewer, and live Chrome verification).
- Asynchronous workflow: Verified on API/worker/Karma (job 63788e22 completed cleanly; interactive Chrome polling E2E pending).
- Feedback and learning: Partially Verified with critical bug (persists notes and history cleanly, but extractRuleKey "ai" bug risks over-suppression).
- Security and reliability: Partially Implemented (token auth, redaction, path sanitization, and job lock recovery exist; unsafe dev defaults active).
- Future integration readiness: Partially Ready (clean module boundaries; working-tree ripgrep and unscoped webhooks remain).

## 12. Critical Findings and Prioritized Gaps

P0 Blockers:
- P0-1 Over-broad AI Rule Key: extractRuleKey (feedback-learning.service.ts:18) returns "ai" for all AI findings, risking repo-wide suppression of AI findings under applyCalibrations. Fix: scope key by pass and focusArea. (Phase 10 / A4)
- P0-2 Permissive Security Defaults: SECURITY_AUTH_REQUIRED=false, unset ALLOWED_REPO_ROOTS and GITHUB_WEBHOOK_SECRET in .env, open CORS in main.ts, and no Angular auth header support. Fix: harden defaults, require allowlist/secrets in production, add Angular token support. (Phase 11 / Phase 13)
- P0-3 Misleading Coverage & Zero-Test Approval Loophole: decision-engine.service.ts:102 sets aiUsed from summary alone, inflating logic_behavior to 100/100 Evaluated; scoring-model.ts gives untested test_confidence 80/100 and allows build+AI approval without tests. Fix: separate summary vs reasoning coverage, return null score when tests are unrun, require test evidence for approval. (Milestone A1)

P1 Intelligence Gaps:
- P1-1 No Target Repo Build/Test Execution: deterministic-evaluator.ts relies on external deterministicChecks[] (always empty from UI). Fix: add sandboxed check runner or CI check ingestion. (A1 / Phase 8 / Phase 12)
- P1-2 Roslyn Absent in Docker: app/backend/Dockerfile lacks .NET 8 and RoslynAnalyzer.dll. Fix: bundle Roslyn in Docker analyzer profile. (Phase 2 / A3 / Phase 13)
- P1-3 Duplicate Missing-Test Findings & Stale Context Cache: semanticDeduplicateFindings misses det-tests-missing vs AI test findings; prepareContextForPrRevision reuses completed sessions without forceRecompute. Fix: suppress duplicate AI test gaps when det-tests-missing fired and pass forceRecompute on explicit re-runs. (A3 / A4)
- P1-4 Working-Tree Ripgrep Coupling: ContextEngine contract lookup runs rg on checkout directory rather than headCommitSha. Fix: use git grep against headCommitSha. (A3)
- P1-5 LLM Hypothesis Coverage Variance: BehavioralReasoningService does not enforce checking every ChangeUnderstanding riskHypothesis. Fix: require structured resolution per risk hypothesis. (A4)

P2 Reviewer Experience Gaps:
- P2-1 Live Chrome E2E verification pending host remote debugging (A6).
- P2-2 Add PR title/branches and inline diff hunks to review detail UI, and visually mute /100 scores when verification is incomplete (A6).
- P2-3 Support optional work-item/specification input so rich context quality and business_compliance become reachable (A3 / A6).

P3 Optimization and Scale:
- P3-1 Adapter-level 429/503 retry/backoff and 400+ file PR load benchmarks (Phase 12).
- P3-2 Retain multi-run review history per revision and tenant-scope GitHub webhooks (Phase 11 / Phase 13).

## 13. Recommended Sequence Next

1. Fix P0-1 (AI ruleKey scoping), P0-3 (coverage split, null untested test score, test-required approval gate), and P1-3 (test duplicate suppression and forceRecompute on re-run) within A1/A4.
2. Fix P1-4 (git grep at headCommitSha) and P1-5 (hypothesis coverage) within A3/A4.
3. Finish A6 interactive Chrome browser verification (P2-1) plus PR header/diff view polish (P2-2), and harden P0-2 security defaults before Phase 12/13.
4. Proceed to Phase 12 (build/test execution integration, Roslyn Docker packaging, 400-file benchmarks) and Phase 13 (production deployment).

## 14. Product Acceptance Verdict

The PR Review Engine is a working, substantially improved engineering review prototype whose semantic summaries, context slicing, evidence checking, and async worker pipeline deliver real value over raw diffs. It is not yet product-acceptable as a standalone merge decision engine or ready for production until real build/test execution, P0 scoring and rule-key bugs, commit-pinned contract search, security defaults, and live Chrome UI verification are resolved.

## 15. Evidence Appendix

Read-only verification executed at commit dd2b38d during this audit:
- Git and Runtime: git status clean on master at dd2b38d; Docker containers pr-review-postgres, pr-review-api, pr-review-worker, pr-review-frontend Up; Node v22.12.0.
- HRMS PR #1 (D:\Projects\HRMS, 9cf971834d): git diff confirmed 8 files (+409/-199), ResignationsController.cs RBAC changes and line 82 EmployeeId/UserId fallback, ResignationMapper fallback strings, and ResignationRepository.cs Include/OrderBy changes.
- Persisted API Review (GET /api/reviews/pr-revisions/d6616c91-9257-47ca-95b0-581d9315ca96): id 706e770f-0bdc-444e-98cc-7dd65017427b, reviewJobId 63788e22-952d-4f17-941b-5fadff074b2c, score 81, recommendation needs_review, aiUsed true, 6 findings (2 deterministic, 4 AI: 3 verified, 1 downgraded, 0 rejected), 10 impacted files, 1 persisted feedback item.
- Backend Checks: npx tsc --noEmit passed; npx eslint passed; npx jest --testPathIgnorePatterns=integration passed 11/11 suites (40/40 tests); npx jest test/pr-integration.spec.ts passed 1/1 suite (2/2 tests). Integration suites (9 Postgres/Git suites) were not re-executed to preserve live database/worker state.
- Frontend Checks: npx ng test --watch=false --browsers=ChromeHeadless passed 3/3 tests; http://localhost:4200/ returned 200 OK serving main-YYA7PAQI.js. Interactive Chrome DevTools inspection failed to connect (DevToolsActivePort ENOENT).
