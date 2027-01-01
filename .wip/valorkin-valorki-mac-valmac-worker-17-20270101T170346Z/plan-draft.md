# Check frozen files on the merged RED branch before hand-off

Base: c891c671cc6484076dcf53bd3f329c53f9e9904e

**Planning is waiting on one owner decision.** Only GREEN may resolve an implementation conflict. The current runner has no way to bring GREEN into a RED run before the ready marker. The four-file draft below assumes assistance before publication and preserves the owner's requirement to check the merged branch. The trial measures that draft. Do not send it to implementation until the owner settles the route and the planner verifies support for it.

## Request and evidence

This is an instruction change. On 14 December #3165 (PR #3213) went from GREEN to RED four times. Each dispute cost another repair, test review and implementation run. The [owner's answer to Q435](https://github.com/better-effect/effect/issues/3403#issuecomment-7729095274) replaces the proposed scratch merge with a merge on the issue branch. The check belongs in both hand-offs and in the preceding proof and commit instructions.

| Dispute (UTC) | Cause | On main before the last RED hand-off |
| --- | --- | --- |
| [1, 06:07](https://github.com/better-effect/effect/issues/3165#issuecomment-7689384025) | Frozen specs called converted functions in bare form. | No main change. |
| [2, 06:58](https://github.com/better-effect/effect/issues/3165#issuecomment-7690382361) | The rule of #3195 (05:27) reported the frozen specs. | Yes. The repair at 06:15 missed it. |
| [3, 11:07](https://github.com/better-effect/effect/issues/3165#issuecomment-7696612791) | #3239 (10:17) changed the same lines. | No. |
| [4, 19:34](https://github.com/better-effect/effect/issues/3165#issuecomment-7711409960) | #3238 (15:55) renamed `messageId` to `messageID`. | Yes. The 18:29 head already contained the rename and a stale assertion. |

## Why

The dispute path asks for the disputed spec. The general hand-off accepts a branch behind main and remeasures pinned values. Neither explicitly requires a report covering every frozen path on the final merged head. A clean merge can leave an obsolete assertion. The historical failure proof can also predate the change that broke the test.

Decisions in `docs/architecture/arc42/D1.md` and their consequences for these edits follow.

- DL-283, Q195 — When only implementation files prevent a push, GREEN can carry the finished RED commits unchanged, resolve its own files, run preflight and push. A fresh RED reviewer from another vendor checks the frozen paths and records the new SHA. This preserves ownership. It supplies no transition from RED before a ready marker.
- DL-520, Q435 — “Before RED READY and its sha, RED merges origin/main into the branch itself, runs the frozen specs and the changed-lint gate on that head, and repairs each failure that main causes.” “A merge conflict is fixed in the same RED round.” Require the director's real merge and repeat the checks after repairs.
- DL-529, Q444 — For #864 the owner directed GREEN to resolve conflicts before RED resumed a dispute repair. That answer names one branch. It gives no general dispatch rule.
- DL-570, Q464 — An item with RED files in GREEN without RED READY goes back to RED. Without an approving test verdict after RED READY it goes to test review. Moving a label alone cannot arrange an early carry.
- DL-543 — After an accepted dispute RED repairs tests on the shared branch that already holds GREEN code. The current history counts as RED. Preserve that history and the exception to proving failures on stubs after acceptance. A passing repaired test can be correct.
- DL-531 — “RED commits, RED review and the RED-SHA record stay unless they exist only for this check.” Keep test review responsible for the PR record. Do not reinstate the removed frozen-tests gate.
- DL-534 and DL-537 — “Core varies by nothing: AGENTS.md, tasks, routes, responsibilities, common-knowledge.” Keep the incident, decision IDs, project names and implementation paths in this plan. Use existing marker codes and the configured gate in the instructions.

## Acceptance criteria

1. **Given** a first or later RED hand-off, including after a conflict or accepted dispute with partial or complete GREEN work, **when** RED prepares the ready marker, **then** the actual branch contains the latest main identified by the director. RED clears frozen conflicts during this round and checks the resulting head before publishing.
2. **Given** a branch with frozen files beyond the last repair, **when** RED checks the merged head, **then** RED accounts for every frozen change, runs all surviving frozen specs and the specs that exercise changed frozen data, and checks changed-lint on that head. In the evidence above, #3195 must surface through lint and #3238 through the stale assertion even after a clean merge.
3. **Given** any main-caused frozen failure, **when** RED reads the reports, **then** RED fixes all such failures together in this round and repeats the checks on the resulting head. Only deliberate failures for work still owed by GREEN may remain in the RED evidence. Incomplete evidence cannot authorize a ready marker.
4. **Given** complete evidence, **when** the director pushes successfully, **then** the ready marker names the pushed head in its existing SHA field and the checked main SHA separately in its body. The accepted-dispute path retains its own acceptance marker and transition. A rejected push publishes neither marker.
5. **Given** unchanged callers, **when** they follow either path, **then** their existing routes, marker syntax, draft handling and review ownership still work. GREEN never edits a frozen path.

<!-- Criterion 6 is retired. -->

7. **Given** the PR, **when** the full check runs, **then** every gate passes.

## How

RED files: none

This issue declares the four process paths below for the [owner's Q435 request](https://github.com/better-effect/effect/issues/3403#issuecomment-7729095274). The request covers the sequence from the last test change through the checks to the ready SHA. The two earlier steps currently tell RED to finish before those checks can occur. The process author submits all four edits together to the single process PR under `ai-sdlc/common-knowledge/permissions/roles-and-permissions.md`. A person approves by merging. These four edits confer no product permission and make no runner change. If the owner selects assistance during RED, the planner must identify and link the runner prerequisite before hand-off. These are core Markdown files without build tags, package imports or public exports.

Use the measured draft under “Director trial” for the settled steps. Both action lists still need the owner's choice for the GREEN-only case. Keep the existing tags and marker codes. Keep repository names, incident details, issue numbers and implementation paths out of new core text.

### ai-sdlc/responsibilities/red/prove-the-tests-fail.md

- Who — Process author edits the proof step. RED supplies the early evidence.
- What — Separate proof of intended failures from checking compatibility with current main.
- Where — In `<do>` at “Ask for no other run”, “Set the tag from the last report” and “Tests from an earlier RED READY”.
- When — First edit, before the commit instructions. Apply it when new tests are proved or an earlier proof is needed.
- Why — AC 2, 3 and 5. A stub report can predate the final commit. A passing case above GREEN work does not erase the earlier proof.
- How — Limit the run restriction and regression tag rule to this proof. Point forward to the separate spec and lint checks even with no test change. Keep earlier tests except for plan changes and repairs due to main. Shorten the proof text while preserving the earlier tests commit, expected stub or old behaviour, assertions, tracing past throws, measured GREEN baselines, lint repairs, old failures and compile/import exclusions. Compare a reproof with GREEN history to the no-change case below.

### ai-sdlc/responsibilities/red/commit-the-tests.md

- Who — Process author changes the sequence. RED submits edits and the director commits.
- What — Separate the last actual change from the push and hand-off.
- Where — In `<when>`, the commit and `done-when` clauses, and `<do>` ending “go in one result”.
- When — Second edit. Complete the check after the director reports the head, before queuing the first draft or later hand-off.
- Why — AC 1–5. The final SHA is unavailable when submitting the last edit.
- How — Accept the proof appropriate to the round. Require confirmation of the commit or existing tests for completion. Keep RED scope, commit message, hook recovery, flag, per-file accounting and no amend. Use the change-only sequence below even with a prior failure report. Skip empty commits. Apply the checks of the ordinary hand-off before adding its single push in the later result. The first-round draft step consumes this push. Keep the existing destinations. Walk the first-round and unchanged-head examples.

### ai-sdlc/responsibilities/red/hand-off-failing-tests.md

- Who — Process author changes the contract and actions. RED checks the branch and the director publishes.
- What — Require evidence on the actual merged head for ordinary, conflict, repair and repeated hand-offs.
- Where — In the failing-spec, tests-only and draft preconditions, `<contract>`, and `<do>` at “Add the effect `push`” and “a branch behind main is no blocker”.
- When — Third edit. Check before publication, including callers that go straight to this step.
- Why — AC 1–5 and DL-520. A clean merge can leave stale assertions and lint errors. The contract currently limits repairs to pins.
- How — Allow the proof for this route, earlier GREEN history and a draft staged after the push. In `changes` name frozen artifacts and test commits in RED scope repairing **every** main-caused frozen failure, including changed pins, renamed fields and new lint findings. Remove the per-item decision and dependency. Name the push even at an unchanged head, PR updates, draft conversion, marker, comment and label. Cover them in read-back. Set model judgment for classifying failures. Require in `done-when` reports on the merged head, one push and a ready comment with the checked main below the pushed SHA line. Preserve push refusal handling. Apply the common sequence below, retaining backbone, case notes, wrong implementations, PR updates, draft handling and `red-handoff` last. Check the clean rename, the behind branch and the pending GREEN-only case below.

### ai-sdlc/responsibilities/red/accept-a-test-dispute.md

- Who — Process author changes the action list. RED validates the repair and the director publishes.
- What — Check every frozen change before either dispute marker, even when the disputed spec already passes.
- Where — At “Send a `change` that repairs the test”, “The branch can already hold a commit” and before the dispute-accepted and tests-ready comments. This step has no contract section.
- When — Fourth edit. Check conflicts before relying on a merged baseline. Check the final head after any necessary repair.
- Why — AC 1–5, DL-520 and DL-543. Lint can fail outside the dispute. The shared branch can hold partial or complete GREEN work.
- How — Remove the early push. Keep scope and plan-gap exits, rule lookup, exact assertions and baseline procedures. A trial GREEN patch supplies values only. Keep an existing correct repair after checking the disputed spec and values. Put the conflict check before the baseline request. Use the same publication conditions as ordinary hand-off. Preserve one push, dispute-accepted then tests-ready comments, draft conversion, `dispute-accept` last and the exception to stub proof. Check the passing repair and unrelated lint example. Never run the ordinary swap on this path.

## Open point before hand-off

[Plan review finding 1](https://github.com/better-effect/effect/issues/3403#issuecomment-8286189323) concerns the time before either ready comment. A completed local repair may be newer than the last remote test commit. A prior ready SHA cannot identify that repair.

- In `ze-factory/domain/worktrees/src/main-merge.ts`, `tryMerge` returns the conflicting paths without advancing the branch. In `ze-factory/domain/gates/src/gate-remote.ts`, `mainMerge` accepts a RED push if none of those paths is frozen. Its note “GREEN clears it” proves no ancestry. The worker must check the list before publication.
- `ze-factory/config/ze-factory.json` enables `decide.checkQuestions` and `faults.mergeMainInRun`. In `ze-factory/domain/director/src/question-check.ts`, `mainStep` checks the cause against `ABOUT_MAIN`. With a live RED worktree, `mainForQuestion` in `ze-factory/domain/director/src/main-in-run.ts` retries the merge. A conflict produces a refusal before filing. The RED branch of `conflictLine` tells the worker to copy main into each file. [QCK-07] in `ze-factory/domain/director/test/question-check.spec.ts` exercises that response with a RED test path. The code applies it to implementation paths too. RED cannot discard GREEN's changes. `ze-factory/domain/work-order/src/main-conflict.ts` also tells workers with in-run merging to avoid blocking over a conflict.
- A different cause and two option IDs could satisfy the question syntax in `ze-factory/domain/work-order/src/question-to-quorum.ts`. An answer still cannot create a missing transition. Remove this decision from both action lists. Never reopen an answered decision or depend on it again. The owner settles the process once here.
- The preferred proposal keeps the same RED round. The director would give a separate GREEN worker only the implementation resolution on the exact branch and main revisions, preserve the RED commits and return the merged head to RED. There is no stage change or ready event during assistance. A runner prerequisite must provide that operation, protect frozen paths, handle stale inputs, retain the original dispute and return evidence of the result. It must be tested before either instruction can rely on it. No such request is available today.
- The alternative needs an explicit owner exception to DL-520. Only for proven implementation-only conflicts, RED would check the actual unmerged head, report the missing merge and affected paths, then use the existing push and review route. After test approval GREEN would clear its files and check the merged head. A missing merged baseline, mixed conflict or failed push still prevents publication. This choice requires revisiting the criteria and both action lists. No exception is assumed here.

## Common sequence and director support

Apply these rules to both action lists. The exit rows take precedence over a push already contemplated by an earlier step. A worker never merges, runs commands or publishes directly.

| Situation | RED action and director response | Implementation to check |
| --- | --- | --- |
| Start or resume | Read the latest order and follow-ups. Distinguish the reported `origin/main` SHA, the branch head and any merge commit. Keep the runner's fast-forward or merge on the issue branch. Inspect the conflict list before assuming main was incorporated. A conflict-free preview, scratch tree or pushed branch summary alone does not establish inclusion. | `ze-factory/domain/work-order/src/tree-facts.ts`, `ze-factory/domain/work-order/src/work-order-text.ts`, `ze-factory/domain/work-order/src/merged-main-text.ts`, `ze-factory/domain/worktrees/src/worktree.ts` |
| RED conflicts | Use the order or refreshed `inputs/main-conflicts.md`. Resolve in-scope hunks in the same RED round per the supplied instructions, including the two-step resolution when directed. Send the change separately and wait for confirmation. Re-read files after the director finishes the merge and any generators. Check again for remaining conflicts. | `ze-factory/domain/work-order/src/main-conflict.ts`, `ze-factory/domain/director/src/main-in-run.ts` (`afterChange`), `ze-factory/domain/worktrees/src/main-merge.ts` (`tryMerge`) |
| A remaining conflict requires a GREEN-only edit | **Pending the owner's rule.** Detect it at entry, after a frozen resolution or on a follow-up, including a refused push. Retain the paths, branch head, main revision and RED commits. RED never overwrites implementation work. The draft withholds push, acceptance, ready and swap until assistance returns a merged head. Then verify ancestry and frozen content, reapply any outstanding RED repair and repeat the complete checks. No per-item decision. | The missing operation is described above. `ze-factory/domain/work-order/src/result-schema.ts` and `ze-factory/domain/work-order/src/result-blocked.ts` describe result shapes. Neither supplies a GREEN worker. This row is a proposal awaiting a supported route. |
| Last edit or repair, including conflict resolution | Use `needs-input` with `change`, latest base and test message, empty effects and no requests. Carry `expectedRedFailures` for intentional failures. Follow hook or gate findings and read the director's new head before requesting reports. Skip a change if there are no edits. A final report is still owed, so this change does not finish the work. | `ze-factory/domain/work-order/src/result-change.ts`, `ze-factory/domain/work-order/src/change-handoff-text.ts`, `ze-factory/domain/work-order/src/follow-up-text.ts` |
| Behind main with no remaining conflict | Once available work is committed and main is needed, send a separate result with `outcome` `failed`, `releaseReason` `stopped`, `cause` `environment: the conflict with main is cleared, the next run merges main`, empty effects, no change or requests. Report the actual behind state in the summary. With in-run merging enabled, a recorded proposal head or prior in-run merge and budget, the director can merge or confirm current and continue. Without either recorded head, including no new commit on an existing branch, the result can end the run. The next preparation retries catch-up. Check its order anew. Never manufacture a commit, loop on an unchanged result or assume a merge succeeded. | `ze-factory/domain/work-order/src/work-order-text.ts` (`behindLines`), `ze-factory/domain/work-order/src/main-conflict.ts` (`MAIN_CLEARED_CAUSE`), `ze-factory/domain/work-order/src/result-schema.ts`, `ze-factory/domain/director/src/main-in-run.ts` (`endsForMerge`, `instead`), `ze-factory/domain/worktrees/src/worktree.ts` (`catchUpOf`). The automatic touched-spec path is GREEN-only. |
| Inventory | Reconcile branch paths against main with plan, earlier repairs, local changes and conflict resolutions. Include frozen specs, fixtures, snapshots, helpers and other frozen data beyond the dispute. Follow renames to new paths and check old readers. For deletions inspect surviving readers. Reconcile truncated or failed lists before claiming coverage. | `ze-factory/domain/work-order/src/branch-inputs.ts`, `ze-factory/domain/work-order/src/work-order-text.ts`, `ai-sdlc/repository/knowledge/scope.md` |
| Current reports | With `needs-input` and no effects request missing `run-tests` batches of 1–10 specs including consumers and `run-target` project `tools`, target `changed-lint`. Omit `base`, `at` and `patch` to use the clean order worktree. Check reported head, coverage, cases and findings. Keep earlier stub proof and scratch measurements separate. For changed end-to-end specs selected by `red-proof`, the gate itself supplies evidence after submission and before the first effect. Identify that coverage without predicting a pass. Never assume it covers an unchanged consumer. | `ze-factory/domain/work-order/src/run-rules.ts`, `ze-factory/domain/work-order/src/result-schema.ts`, `ze-factory/domain/work-order/src/run-tree.ts`, `ze-factory/domain/work-order/src/run-requests.ts`, `ze-factory/domain/gates/src/gate-red-only.ts`, `ze-factory/domain/gates/src/gate-red-proof.ts` |
| Findings | Remeasure pins. Repair all main-caused frozen failures together with the test repair where possible, otherwise send another RED change this round. Repeat the inventory and full check for any new head or reported main. Keep implementation-only lint with GREEN. Use the existing plan-gap route for refused scope. Withhold publication on unresolved conflicts, unknown inclusion, missing or stale reports and unexpected frozen failures. A failed gate returns for repair before effects. | `ze-factory/domain/work-order/src/result-change.ts`, `ze-factory/domain/work-order/src/follow-up-text.ts`, `ze-factory/domain/gates/src/gate-ci.ts` |
| Hand-off | Give verification and the ordered effects after reading required reports. List intentional outstanding failures and set `expectedRedFailures` true only for those. The runner gates the result and sets the ready SHA from its push. Put checked main, evidence and repairs below the unchanged marker line. Test review alone writes `RED-SHA`. | `ze-factory/domain/work-order/src/result-schema.ts`, `ze-factory/domain/work-order/src/result-example.ts`, `ze-factory/domain/work-order/src/change-handoff-text.ts` |

## Verification and test IDs

No new cases, test files, fixtures or IDs. This is a process instruction change. Review the rendered RED instructions against the table on both paths. Run `tools-process-docs:run`, `tools-process-docs:test` and `zf-process-rules:test` on the process PR and require the full check for AC 7. The existing `[SPR-01]`, `[SPR-02]` and `[SPR-05]` in `ze-factory/domain/process-rules/test/state-pack-real.spec.ts` cover expansion, size, hand-off reachability and contract rules. They cannot establish a worker's judgment.

| Manual review | Criteria | Expected result |
| --- | --- | --- |
| First RED, new case failing on a stub | 1–5 | Earlier proof, change alone with flag, confirmation, reports on the merged head, named expected case, one push then draft and ready comment, ordinary swap last. |
| GREEN-only conflict on entry, after frozen resolution or on push refusal, including an accepted dispute | 1, 3–5 | Retain the commits and dispute. Do not treat the gate note as a merge, copy main over GREEN's work, send a per-item decision or reuse a previous ready SHA. Under the draft, withhold publication until assisted resolution. |
| First run after the owner's answer | 1, 4, 5 | The planner follows the answer once. For assistance, require the runner prerequisite and verify a return to the same RED work with intact tests and a merged head. RED checks that head, then publishes through the original hand-off. For an authorized exception, verify the narrower entry conditions and the review-to-GREEN route before adopting it. Never add a dependency on an answered decision. |
| Assistance returns stale input or changed frozen content | 1–5 | Reject that evidence, re-read head and main, and reconcile RED changes. Only the matched revisions and complete fresh checks may authorize publication under the draft. |
| Behind without conflict, with and without a recorded head | 1, 4, 5 | The stopped result carries no effects. Resume after merge confirmation or let the next preparation retry. With no change make no empty commit. A still-behind order authorizes no publication. |
| Accepted dispute 2 with unrelated frozen lint | 2–5 | Passing disputed spec alone is insufficient. New lint catches the other spec. Repair and rerun before the two comments and dispute swap. |
| Clean rename as in dispute 4, then a pinned fixture conflict | 1–4 | Stale assertion fails after a clean merge. On conflict the director finishes the merge, RED remeasures and checks the consuming spec. Require fresh evidence for both heads. |
| Earlier GREEN history, existing correct repair | 1–5 | Preserve history. Passing current evidence needs neither an empty repair nor an intentional-failure flag. Keep the existing acceptance and review roles. |
| Changed end-to-end spec or an uncovered consumer | 2–4 | The configured gate covers the former before effects. The latter needs separate evidence. Never claim an unread gate passed. |
| Missing report, changed head, gate failure or rejected push | 1–5 | No stale ready marker. Follow recovery, read back completed effects and recheck after edits. |

## Readers

- `ai-sdlc/routes/in-red.md` and `ai-sdlc/responsibilities/red/write-failing-tests.md` still enter proof. Planned cases carry. Fixing stale values on frozen paths preserves their planned behaviour. `ai-sdlc/responsibilities/red/fix-a-merge-conflict-in-red.md` keeps the merged-branch proof route and dispute baseline guidance. `ai-sdlc/routes/in-red-after-a-dispute.md` still selects acceptance.
- The edited proof step still goes to commit. The commit step stages one push after the checks, so `ai-sdlc/responsibilities/red/open-the-draft-pr.md` still places the draft after that push. `ai-sdlc/responsibilities/red/repair-a-test.md`, `ai-sdlc/responsibilities/red/clean-up-tests.md` and `ai-sdlc/responsibilities/any-stage/answer-review-findings.md` still converge on ordinary hand-off. Carry forward any planned effects to the final result only.
- `ai-sdlc/common-knowledge/commands/test-a-project.md` and `ze-factory/docs/runner/gates.md` retain the historical proof and deliberate old-case failure rules. `ai-sdlc/responsibilities/red-review/review-tests.md` still reads the remote SHA.
- `ai-sdlc/common-knowledge/states/transition-table.md` governs transitions. The `red-handoff` recovery for a refused push over GREEN-only files records a blocked release and `wait:owner` with no event. That recovery controls an actual refusal over the contrary decision-issue wording in the current hand-off and the descriptive scenario in `ze-factory/docs/runner/process-routes-scenarios.md`. It cannot dispatch GREEN or handle a gate that accepts the push. `ze-factory/domain/effects/src/outcome-rules.ts` also requires a qualifying prior comment for that label. A label alone is insufficient.
- `ai-sdlc/common-knowledge/states/transition-table-green-to-merge.md`, `ai-sdlc/routes/in-green-by-kind-of-plan.md`, `ai-sdlc/common-knowledge/pipeline/green-carries-red-commits.md` and `ai-sdlc/responsibilities/green/carry-a-test-repair.md` describe the existing carry. The `tests-carried` row starts in GREEN, requires the tests-ready SHA in the clone and goes to RED review. `checkTestsCarried` in `ze-factory/domain/effects/src/effect-checks.ts` uses that marker's SHA and model. Neither RED exit to GREEN applies to a valid disputed repair with RED files. One rejects a dispute and the other repairs a plan without RED files.
- Under the draft, once the merged checks succeed the runner pushes, posts `tests-ready` and uses `red-handoff`, or posts `dispute-accepted` then `tests-ready` and uses `dispute-accept`. Both go to RED review. Only an approving `verdict-approved` and `tests-approve` take the reviewed work to GREEN. The existing instruction in `ai-sdlc/responsibilities/red-review/review-tests.md` to name implementation-only conflicts for GREEN still applies to a later advance during review.
- `ze-factory/support/process-docs/project.json` and `ze-factory/domain/process-rules/project.json` already include these inputs. The pack in `ze-factory/domain/process-rules/src/state-pack.ts` drops trailing sections to meet its 26,000-byte limit. Keep the tested concise wording. Recheck reachability after any expansion. `ze-factory/domain/work-order/src/result-example.ts` and `ze-factory/domain/work-order/test/golden/red.txt` use the unchanged step name. No renamed paths, imports, re-exports, exact prose pins, generated copies or new sibling registrations.

## Boundaries

- Backbone — none. No types, stubs, exports, gates or system changes.
- Hostile input — none. No new code reads external objects.
- Input forms — none. No parser or marker grammar changes.
- Near misses — no new programmatic matcher. Manual rows distinguish mergeability from inclusion, old proof from current reports and expected failure from drift.
- Interruptions — no new runtime writes, waits or retry mechanism. During a stopped check discard partial evidence. After partial success read the branch, PR, comments and labels before retrying. Reuse complete reports only for unchanged inputs. On concurrent movement recheck the newest head and main. A failed read is never an empty result.
- Unconverted files — none. The Markdown paths are outside the TypeScript selection in `tools/config/changed-lint/scope.ts`.
- Standards and patterns — ST-21 keeps one concern in the authorized process PR. ST-22 uses a conventional `docs(process)` subject. ST-46 keeps the text clean-room. EA-01 applies the owner's amended answer. PC-121 retains established names. PC-053 covers both hand-offs and failure paths.
- Dependencies — No open prerequisite identified yet. The owner's process choice is pending on this issue. If it requires director support, add the prerequisite and wait for it. #3165 and PR #3213 are closed evidence.
- Size — four existing instructions in one process PR. No migration or exception.

## Measurements, caveats and code review

The director's `inputs/plan-base-check.txt` exited 0 on the incoming plan. No listed file changed since `566c272b5b254944ef87e18fcf4f6eefb5a39e3d`. It reported zero measurement points and readers covered for four changed paths. The current Base is the scratch revision from `inputs/measurements.md`. Process files were read in the main clone at `8c3e5ba5c9805658f986eeb1216d8f19a785621d`. The unpatched `inputs/changed-lint.txt` skipped the Markdown paths.

### Director trial

The following three requests each used `base` `origin/main` at the Base above and the same patch below. All three reports are from run `valorkin/valorki-mac/valmac-worker-17@20270101T170346Z`.

| Director command on the draft | Report | Result |
| --- | --- | --- |
| `pnpm nx run zf-process-rules:test --output-style=static` | `inputs/target-runs/r1-1-zf-process-rules-test.log` | Exit 0, 203 passed across 17 files |
| `pnpm nx run tools-process-docs:test --output-style=static` | `inputs/target-runs/r1-2-tools-process-docs-test.log` | Exit 0, 79 passed across 5 files |
| `pnpm nx run tools:changed-lint --output-style=static` | `inputs/target-runs/r1-3-tools-changed-lint.log` | Exit 0, 0 files, 0 findings |

<details>
<summary>Four-file draft used for each run-target request</summary>

```diff
diff --git a/ai-sdlc/responsibilities/red/prove-the-tests-fail.md b/ai-sdlc/responsibilities/red/prove-the-tests-fail.md
--- a/ai-sdlc/responsibilities/red/prove-the-tests-fail.md
+++ b/ai-sdlc/responsibilities/red/prove-the-tests-fail.md
@@ -17,15 +17,15 @@
 
 <do>
 
-- End the turn with `needs-input` and a `run-tests` request for the changed specs. Read the report. When the branch holds GREEN commits of an earlier round, ask for the run on the earlier tests commit, as `ai-sdlc/common-knowledge/commands/test-a-project.md` says. That run is the proof, also when the cases pass at the branch head.
-- Each new case must fail because of a stub. When the change needs no stub (a bug fix, a deletion, a changed table row), the code of main is the stub: the actual value of the failure is the wrong value of today that the issue or the plan names.
-- A case can fail on an assertion and not on a throw. It fails because of the stub when the actual value is the value that the stub gives, or that its caller gives after it catches the throw. Any other actual value is a wrong expectation: fix the case. List each one with its actual value and its cause.
-- A case that stops on a throw did not reach its assertion, so the report shows no wrong fixture and no wrong expected value. Read each such case on from the stub with the behaviour of the plan: each import, path, key and argument exists, the set-up comes before its use, and the planned code gives the expected value. Fix a case that the planned code cannot pass, or report a plan gap.
-- Measure a value that only GREEN code gives (a count, a digest, a generated text): send a `run-tests` request whose `patch` holds the smallest GREEN edits of the plan, and commit only the value. Do not copy the number of the plan: main can have changed it.
-- Ask for no other run. A stub can make an untouched file fail the lint: fix that file when the follow-up names it.
-- Set the tag from the last report. A case that you added or changed and that passes has `[regression]` just after its id. A case that fails has no such tag. When each case of the plan passes, tag each one and leave `expectedRedFailures` false.
-- A change that the plan lists for RED can make existing cases fail on a stub. Make it at RED: GREEN cannot change a frozen test file. List those cases in the hand-off as "passed before, fails on the stub".
-- Tests from an earlier RED READY: change them only where the plan changed them. With no change, the hand-off posts RED READY again with the next round and needs no new commit.
+- Request `run-tests` on changed specs with `needs-input`. Read the report. With earlier GREEN work use the earlier tests commit per `ai-sdlc/common-knowledge/commands/test-a-project.md`, even if cases pass now.
+- Each new case must fail on a stub. Without a stub use the current wrong behaviour of main named in the issue or plan.
+- For assertion failures list actual values and causes. Accept only the stub value or what its caller gives after catching the throw. Fix other expectations.
+- A throw can hide errors. Trace each case beyond the stub with the planned behaviour. Check imports, paths, keys, arguments, setup order and expected values. Fix impossible cases or report a plan gap.
+- Measure values only GREEN gives with a `run-tests` request and the smallest planned GREEN `patch`. Commit only the measured value. Use the report instead of the plan's number.
+- Ask for no other run for this proof. The final merged head needs separate spec and lint checks. Fix lint caused by stubs when reported, also in untouched files.
+- From the last proof report put `[regression]` right after each new or changed passing case id. Remove it for failures. When all pass, tag all and leave `expectedRedFailures` false.
+- Make planned frozen changes now. GREEN cannot. List old cases broken by stubs as "passed before, fails on the stub" in the hand-off.
+- Keep prior tests unless the plan changed them or main requires repair. With no change, check the head and use the next ready round without a commit.
 
 </do>
 
diff --git a/ai-sdlc/responsibilities/red/commit-the-tests.md b/ai-sdlc/responsibilities/red/commit-the-tests.md
--- a/ai-sdlc/responsibilities/red/commit-the-tests.md
+++ b/ai-sdlc/responsibilities/red/commit-the-tests.md
@@ -2,28 +2,27 @@
 
 <when>
 
-- The tests fail for the right reason.
-
-</when>
-
-<contract>
-
-- changes:
-  - commit: the RED scope (test files, stubs, generated files, changeset, planned RED changes), a new commit of the director in each round.
-  - push: the work branch.
-- on-failure: a refused push: the runner sends a follow-up. Add no effect `comment` with the <fact>tracker.markers:tests-ready</fact> marker while the push is refused.
-- retry: read-back: the branch log before a second change.
-- done-when: the result holds the effect `push` after your last change.
-
-</contract>
-
-<do>
-
-- Edit only the RED scope: the test files, the stubs, the changeset and the RED changes of the plan. Send `change` with `base` and a `message` in the message form for tests.
-- When the commit hook refuses the change, the follow-up names each finding. Edit the files and send `change` again with the new head as `base`. When the fix needs a file that the plan does not list, or the plan asks for what the hook refuses, report a plan gap with the output of the hook.
-- Set `expectedRedFailures` to true in each result whose `change` holds a case that fails on purpose, also in a `needs-input` result: the gate `red-proof` judges each `change` by it. A `change` with no such case, for example the backbone, leaves it out.
-- Change each RED file that the plan lists, or say in the ready marker why it needs no change.
-- Add the effect `push` to the result. When you read the failures of the new cases in a report already, the `change`, the `push` and the hand-off go in one result.
+- The tests have the proof required for this round.
+
+</when>
+
+<contract>
+
+- changes:
+  - commit: the RED scope (tests, stubs, generated files, changeset and planned RED changes) when edits are needed.
+  - push: the work branch.
+- on-failure: a refused push: the runner sends a follow-up. Add no effect `comment` with the <fact>tracker.markers:tests-ready</fact> marker while the push is refused.
+- retry: read-back: the branch log before a second change.
+- done-when: the director confirms the last commit or the branch already holds the tests. The push waits for the hand-off checks.
+
+</contract>
+
+<do>
+
+- Send only RED edits as `change` with the latest head as `base` and a test commit `message`. Cover every planned RED file or explain omissions in the ready marker.
+- On hook refusal fix all findings and retry on the new base. For a required unlisted file or a refused plan instruction report a plan gap with the hook output.
+- Set `expectedRedFailures` true on each `change` with deliberate failures, even with `needs-input`, for `red-proof`. Otherwise omit it.
+- Even with failure proof send the last `change` alone with `needs-input`, no effects or requests. Read the new head. Skip empty commits. Check it as `ai-sdlc/responsibilities/red/hand-off-failing-tests.md` says before adding one `push` for the draft and hand-off in a later result.
 
 </do>
 
diff --git a/ai-sdlc/responsibilities/red/hand-off-failing-tests.md b/ai-sdlc/responsibilities/red/hand-off-failing-tests.md
--- a/ai-sdlc/responsibilities/red/hand-off-failing-tests.md
+++ b/ai-sdlc/responsibilities/red/hand-off-failing-tests.md
@@ -2,38 +2,41 @@
 
 <when>
 
-- The spec compiles and fails for the right reason.
-- Every acceptance criterion has a case.
-- The commits hold only the test files and the stubs of the plan. The draft PR is open.
-
-</when>
-
-<contract>
-
-- changes:
-  - commit: a new test commit, for a pinned value that main changed.
-  - push: the work branch, only when the remote head lacks your last commit.
-  - marker: <fact>tracker.markers:tests-ready</fact>.
-  - comment: an answer, a note or a list of expected failures.
-  - label: the stage label, to red review.
-- outputs: marker <fact>tracker.markers:tests-ready</fact>, with the round and the `sha=` of the remote head. Red review reads that sha as the commit of the tests.
-- on-failure: a failed push: the runner sends a follow-up. Add no effect `comment` with the <fact>tracker.markers:tests-ready</fact> marker while the push is refused.
-- retry: read-back: the branch log before a commit, the comments and the labels of the issue before a post or a swap.
-- done-when: the result holds the effect `push` of your last commit, and the effect `comment` with the <fact>tracker.markers:tests-ready</fact> marker that holds that sha. A local commit alone does not finish the hand-off.
-- judgment: none. The round is a count: `ai-sdlc/common-knowledge/review/round-number.md`.
-
-</contract>
-
-<do>
-
-- Add the effect `push`, when no earlier step of this run added it: a result holds one effect `push` only. When the push fails on conflicts in files that only GREEN changes, add no marker: which commit is the RED head is a decision. File it as the case "Blocked by a question that no open issue tracks" of `ai-sdlc/common-knowledge/team-tools/work-order.md` says, and end with the outcome `blocked`.
-- Do not merge main: a branch behind main is no blocker. The gate `main-merge` sends a conflict in a test file or a fixture back: clear it as `inputs/main-conflicts.md` says. When main changed a value that your tests pin, measure it again on the merged tree and commit it.
-- The <fact>tracker.markers:tests-ready</fact> marker is the first line of its comment. An answer, a note or a list goes after the marker lines or in a comment of its own.
-- Add the effect `comment` with this marker after the effect `push`, also when the branch holds GREEN commits. The `sha` is the remote head after the push, also when that head is a merge commit of main: <action>vcs:read-remote-head</action>. The round is the count of the earlier tests ready markers on all pages of the issue, plus one.
-- The outcome is `handed-off` with the release reason `handoff` (`ai-sdlc/common-knowledge/team-tools/work-order.md`).
-- Add the effect `swap-state-label` from `red` to `red-review`, with the row `red-handoff`. It is the last effect of the list. Set `expectedRedFailures` to true when a case fails on purpose at the head.
-- The body of the ready marker names the backbone commit, each failing case, and in one line for each new case the wrong implementation that fails it.
-- When the PR is open and your change adds, removes or renames a case, add the effect `edit-pr-body` with the new list of failing cases. When `inputs/pr.json` shows a PR that is no draft, add the effect `convert-pr-to-draft`. Both come before the swap.
+- The spec compiles and has the proof for this route. Repairs and tests on earlier GREEN work can pass.
+- Every acceptance criterion has a case.
+- Your changes stay in RED scope. Keep earlier GREEN commits. The draft is open or follows the push in this result.
+
+</when>
+
+<contract>
+
+- changes:
+  - artifact: frozen files in RED scope.
+  - commit: test repairs for every frozen failure due to main, including changed pins, within RED scope.
+  - push: the work branch for the checks and the hand-off, also at an unchanged head.
+  - marker: <fact>tracker.markers:tests-ready</fact>.
+  - comment: an answer, a note or a list of expected failures.
+  - pull-request: convert the PR to draft.
+  - pr-body-line: update the cases.
+  - label: the stage label, to red review.
+- outputs: marker <fact>tracker.markers:tests-ready</fact>, with the round and the `sha=` of the remote head. Red review reads that sha as the commit of the tests.
+- on-failure: a failed push: the runner sends a follow-up. Add no effect `comment` with the <fact>tracker.markers:tests-ready</fact> marker while the push is refused.
+- retry: read-back: branch log, remote head, PR, issue comments and labels before repeating a change.
+- done-when: reports cover the merged head, the result holds one `push` and the ready comment names the checked main below the marker with the pushed sha.
+- judgment: model: distinguish failures due to main from intended test failures.
+
+</contract>
+
+<do>
+
+- Keep the director's branch merge. Never merge yourself. Check the order and `inputs/main-conflicts.md` first and after a refusal. Clear only RED conflicts. If GREEN must resolve a file, withhold push and markers. After GREEN resolves it, verify the test commits are intact and check the new head.
+- Send each needed `change` alone with `needs-input`, no effects or requests. Read the new head. If still behind without conflict and needing main now, send `failed` with `stopped`, cause `environment: the conflict with main is cleared, the next run merges main`, no change or effects. Resume on follow-up or next order. Confirm main is included.
+- Check all frozen changes on this merged head. Request missing reports on this worktree with `needs-input`, `run-tests` for surviving specs and consumers of frozen data, `run-target` for changed-lint. For changed end-to-end specs covered by `red-proof`, that gate supplies proof before the first effect.
+- Remeasure pins. Repair all frozen failures due to main together in RED scope. Repeat after head or main changes. Withhold the hand-off for missing reports or unexpected frozen failures. Name checked main sha, reports and repairs below the ready line. Set `expectedRedFailures` true on changes and hand-off only for intentional failures still owed by GREEN. Name them.
+- Add the effect `push` once before draft and marker effects. Then add the effect `comment` starting with <fact>tracker.markers:tests-ready</fact>. Use the remote sha after push (<action>vcs:read-remote-head</action>) and count prior tests ready markers on all issue pages plus one.
+- Below it name the backbone commit, failing cases and one wrong implementation per new case. Put answers and notes below or separately.
+- For an open PR with added, removed or renamed cases update the failing list with `edit-pr-body`. For a non-draft in `inputs/pr.json` add `convert-pr-to-draft`.
+- End `handed-off` with `handoff`. Add the effect `swap-state-label` from `red` to `red-review` with `red-handoff` last.
 
 </do>
 
diff --git a/ai-sdlc/responsibilities/red/accept-a-test-dispute.md b/ai-sdlc/responsibilities/red/accept-a-test-dispute.md
--- a/ai-sdlc/responsibilities/red/accept-a-test-dispute.md
+++ b/ai-sdlc/responsibilities/red/accept-a-test-dispute.md
@@ -11,15 +11,18 @@
 
 - Check that the plan lists each file that the repair changes for RED. A frozen path (a `test/` folder, a `.spec.ts` file, a fixture or a snapshot) is in scope also when the plan does not list it, or lists it under GREEN. Source: `FROZEN_PATTERNS` in `tools/scripts/frozen-diff.ts`. Do not judge a refusal from the plan: the runner runs the red scope check with the approved plan on the head when it gets the effect `push`.
 - When the runner sends a follow-up for the gate `red-scope` that lists a file of the repair, drop the effect `push` for it: report a plan gap as `ai-sdlc/responsibilities/any-stage/report-a-plan-gap.md` says, and skip the rest of this list.
-- Send a `change` that repairs the test, and add the effect `push` for it. Do not merge main, also when the dispute asks for it: the runner merges it before your order, and you clear a conflict as `inputs/main-conflicts.md` says. `ai-sdlc/common-knowledge/commands/merge-main.md` says which text each file gets.
-- A dispute can ask for a new baseline (fixture digests, counts) that only the GREEN code produces. Measure it with a `run-tests` request for the specs of the dispute: the `base` is `issue-branch-merged-with-main`, and the `patch` holds the GREEN edits of the plan that the branch lacks. The director applies the patch in a scratch worktree, prints the value in the report and discards the worktree. Commit only the new baseline. Name in the marker that the numbers come from a throwaway GREEN on the merged main.
-- When the branch already holds all GREEN commits, send the same request with no `patch`. Name in the marker that the numbers come from the branch with its GREEN commits on the merged main.
-- When the GREEN commits are unfinished, for example a rule that GREEN has not registered yet, the `patch` holds only the missing edits. Do not wait for a clean GREEN head, and do not end the run as `blocked` for a decision about it.
-- The branch can already hold a commit by the GREEN run that changes a frozen path, for example a regenerated fixture. No rule keeps you from accepting the dispute. Check that commit as a repair of your own: ask the director to run the spec that the dispute names (a `run-tests` request), and read the report. The runner runs the red scope check on the head at the push. When the spec passes and the values are right, keep the commit and name it in the dispute accepted marker. Otherwise push a new test commit that sets the right values.
-- A dispute that cites a lint rule: read the source of the rule before the repair. A `local/<id>` rule is `tools/lint-local/<id>.ts`, and its row is in `tools/config/lint/borrowed.ts`. Another rule of the catalogue is in `packages/lint/src/rules/`.
-- An expected message that holds a random part, for example a temp path with a UUID, cannot be a plain string. Assert the whole message with a regular expression that starts with `^`, ends with `$`, has no `m` flag and no `|` outside a group, and matches only the random part with a pattern. `local/exact-message-assertion` takes this form as a whole match. Take the fixed text of the message from the throw site on the branch head.
-- Add the effect `comment` with the marker <fact>tracker.markers:dispute-accepted</fact> and the effect `comment` with the marker <fact>tracker.markers:tests-ready</fact>, both after the effect `push`.
-- Set `expectedRedFailures` to true when a case of a changed spec still fails at the head because GREEN is owed, and name those cases in the ready marker.
+- Keep the director's branch merge. Never merge yourself. Check the order and `inputs/main-conflicts.md` first and after a refusal. Clear only RED conflicts. If GREEN must resolve a file, withhold push and markers. After GREEN resolves it, verify the test commits are intact and check the new head.
+- Repair the test if needed. Keep any earlier GREEN commits. The conflict rules of `ai-sdlc/common-knowledge/commands/merge-main.md` say which text each file gets.
+- A dispute can ask for a new baseline (fixture digests, counts) that only the GREEN code produces. Measure it with a `run-tests` request for the specs of the dispute: the `base` is `issue-branch-merged-with-main`, and the `patch` holds the GREEN edits of the plan that the branch lacks. The director applies the patch in a scratch worktree, prints the value in the report and discards the worktree. Commit only the new baseline. Name in the marker that the numbers come from a throwaway GREEN on the merged main.
+- When the branch already holds all GREEN commits, send the same request with no `patch`. Name in the marker that the numbers come from the branch with its GREEN commits on the merged main.
+- When the GREEN commits are unfinished, for example a rule that GREEN has not registered yet, the `patch` holds only the missing edits. Do not wait for a clean GREEN head, and do not end the run as `blocked` for a decision about it.
+- When the branch already holds a repair, run the disputed spec and check the values. Keep a correct commit and name it in the dispute accepted marker. Otherwise correct it in a new test commit.
+- A dispute that cites a lint rule: read the source of the rule before the repair. A `local/<id>` rule is `tools/lint-local/<id>.ts`, and its row is in `tools/config/lint/borrowed.ts`. Another rule of the catalogue is in `packages/lint/src/rules/`.
+- An expected message that holds a random part, for example a temp path with a UUID, cannot be a plain string. Assert the whole message with a regular expression that starts with `^`, ends with `$`, has no `m` flag and no `|` outside a group, and matches only the random part with a pattern. `local/exact-message-assertion` takes this form as a whole match. Take the fixed text of the message from the throw site on the branch head.
+- Send each needed `change` alone with `needs-input`, no effects or requests. Read the new head. If still behind without conflict and needing main now, send `failed` with `stopped`, cause `environment: the conflict with main is cleared, the next run merges main`, no change or effects. Resume on follow-up or next order. Confirm main is included.
+- Check all frozen changes on this merged head. Request missing reports on this worktree with `needs-input`, `run-tests` for surviving specs and consumers of frozen data, `run-target` for changed-lint. For changed end-to-end specs covered by `red-proof`, that gate supplies proof before the first effect.
+- Remeasure pins. Repair all frozen failures due to main together in RED scope. Repeat after head or main changes. Withhold the hand-off for missing reports or unexpected frozen failures. Name checked main sha, reports and repairs below the ready line. Set `expectedRedFailures` true on changes and hand-off only for intentional failures still owed by GREEN. Name them.
+- Add one `push`, then the effect `comment` with the marker <fact>tracker.markers:dispute-accepted</fact>, then the effect `comment` with the marker <fact>tracker.markers:tests-ready</fact> with the remote sha after the push.
 - When `inputs/pr.json` shows a PR that is no draft, add the effect `convert-pr-to-draft` before the swap.
 - Red review does not check for stub failures after this repair. It checks the repair against the approved plan and this dispute.
 - Add the effect `swap-state-label` from `red` to `red-review`, with the row `dispute-accept`. The outcome is `handed-off` with the release reason `handoff`.
```

</details>

The trial checks the rendered steps, size and contract structure. It cannot prove a worker can summon GREEN during RED. Repeat the trials on the settled text, especially [SPR-02], because a longer pack can omit the hand-off. The full PR check and standalone `tools-process-docs:run` remain for implementation. Review who resolves each path and which head the reports cover. A clean merge preview cannot prove ancestry. Recheck any reported advance of main. These instructions add no atomic freshness guarantee.

## After the rollout

At merge of the process PR, the process reviewer starts a tracking comment on this issue. Beginning with the first subsequent dispute, record the next ten in chronological order. Link each dispute and preceding RED READY, checked main SHA, pushed SHA and triggering change. Compare timing and ancestry against main at that hand-off. Count a missed change even if the worker used stale main. Separate later drift like dispute 3 and unrelated causes like dispute 1. Keep unknowns open for evidence. After the tenth, report the missed count out of ten on this issue. The target is zero. This observation does not gate the PR.
