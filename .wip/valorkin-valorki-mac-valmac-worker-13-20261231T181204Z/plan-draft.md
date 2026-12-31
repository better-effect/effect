## What

Apply the expired-claim decision in [DL-279 (#1704)](https://github.com/better-effect/effect/issues/1704) to the supervisor process. The current I26 first-RED instructions escalate when the writer cannot be found. DL-279 directs the supervisor to free an expired claim in that case and lets a new worker retake it from the current branch head.

## Original acceptance

- The I26 and I27 rows, first RED claim rules, and supervisor runbook describe the same DL-279 handoff when an expired claim's writer cannot be found.
- The release identifies the expired lease and records the freshly fetched head for the first RED branch. The handoff leaves the branch in place and preserves the existing non-force-push fence. A later push from the previous writer follows W08.
- The rules preserve unexpired leases. Use the #1625 chronology to show how to distinguish an expired lease from a newer lease posted by the same writer.
- Follow row P11 for the process PR slot.

Related: #1625, #1704, DL-219.

Base: fa25d0f6cdbd877a1375b1ff2f8ec38335797fbd

## Why

[DL-279, Q191](https://github.com/better-effect/effect/issues/1704) says “when a claim has expired and its writer can't be found, the supervisor frees it (AGENTS.md §4), and a new worker retakes it from the current branch head. A late push from the old writer is a duplicate (row W08).” Apply that rule to the current holder check, supervisor report and first RED retake below. [The decision record links this enforcement issue](https://github.com/better-effect/effect/issues/1704#issuecomment-7436591364).

In `docs/architecture/arc42/D1.md`, DL-219 says “Every decision is enforced by lint or a process rule, without asking the owner again.” Add the missing process rule. DL-219 does not say which worker may edit a process file: see “Permission for the edits”. DL-597 says “Code does the exact work first, and a model reads a thing once.” Keep takeover in the runner. It also says “The rule that a person merges a process PR stays.” Apply that at the PR step. DL-462 says “P11 counts only hand-written process files: a linguist-generated=true path does not take the process-PR slot.” These edits take that slot. No later decision found reverses the expiry rule.

As `ai-sdlc/repository/knowledge/sources.md` explains, the numbered process table, numbered AGENTS sections and old runbooks have moved. The active equivalents of I26 and I27 are the holder and takeover rules and the repeated-expiry sign. The sweep reaches the supervisor report from `ai-sdlc/tasks/run-a-sweep.md`. Its current “A session shows as running” condition misses the writer who cannot be found. The runner already handles expiry. The instructions still need to connect that case to the branch, release evidence and duplicate handling. Keep the historical row names as pointers in the text, without recreating the old files.

## Acceptance criteria

1. **Given** a still-current expired claim with a missing writer, **when** the supervisor checks it, **then** the holder rule, repeated-expiry guidance, supervisor report and first RED instructions all allow immediate runner takeover. Missing contact alone requires no proof of shutdown, question or owner wait. Independent escalation and existing holds still apply.
2. **Given** such a first RED takeover, **when** the release and retake are recorded, **then** the record identifies the exact expired lease and the freshly fetched starting head of the issue branch. The branch and all pushed commits remain. Only the current holder can advance it by the normal gated non-force push. A late push by the superseded run is a W08 duplicate.
3. **Given** a live lease, **when** a check finds an older expiry, a missing writer or a later instruction about that expiry, **then** it leaves the live claim and ref alone, including a newer claim by the same writer. Demonstrate both outcomes with the chronology below.
4. **Given** a hand-written process change, **when** its author prepares the PR, **then** the current P11 slot rule applies and a person merges it.
5. **Given** existing readers and unchanged callers, **when** they read the process files and markers, **then** they continue to work with the existing paths, marker grammar, effects and transitions.
6. **Given** the PR, **when** the full check runs, **then** every gate passes.

## Permission for the edits

- All eight files below are process paths. `ai-sdlc/common-knowledge/permissions/roles-and-permissions.md`, section “Process changes”, says that the file list of a plan does not cover a process path.
- The permitted case is case 2: a person asks for the change and declares its files. The request for that permission is the open question on #1708, which names the same eight paths. Its evidence is the `ANSWER` or `APPROVED BY A PERSON` marker of a person that answers it.
- No such marker exists at this Base. Until it exists, GREEN edits no file of this plan.
- When the person chooses to make the change instead (case 1), the person takes the place of the GREEN author in each Who line. GREEN then edits nothing.
- The declared list is exactly the eight headings of “How”. A file outside it needs a new request.
- None of the eight is a permission file, and no edit widens what a role may do.

## How

RED files: none

Only hand-written process text changes. No executable behaviour, test files, public names, product edits, new powers or new markers. “The permitted author” means the GREEN worker after the answer of a person, or that person: see “Permission for the edits”.

### ai-sdlc/common-knowledge/claiming/claim-holder-and-claim-refs.md
- Who: the permitted author writes it. The process reviewer checks it.
- What: Add the DL-279 decision order, the I26 and I27 cases, the first RED retake record and W08. Include the short #1625 chronology. This file holds the one full text of the record. The other files point here.
- Where: Under “The holder of an issue”, before “A claim ref that stays”. Keep the existing matching, trust and quarantine rules.
- When: First, as the common rule for the steps below. No prerequisite merge.
- Why: AC1–3 and AC5, DL-279. The same worker and ref name can serve successive leases.
- How: 1. Read the newest trusted markers across stages in creation order, breaking ties by comment ID. Apply matching releases and the existing effective expiry. A beat changes expiry without reordering claims. 2. At takeover the runner rereads the markers and confirms the same claim comment is newest, no matching release ended it and no live holder exists. A changed claim, renewed lease or failed read stops that attempt. 3. If still expired, use the existing runner release and claim-ref takeover below. 4. Define a first RED retake: the newest claim before yours is a red claim that a `reason=lease-expired` release ended, and no red review verdict exists on the issue or its PR. A tests ready marker does not end first RED. 5. State the record rule of “Release record and execution”, points 2 to 4, and the late-writer rule. Check the worked example in both orders.

### ai-sdlc/routes/in-red.md
- Who: the permitted author writes it. The process reviewer follows each line of the switch.
- What: One short paragraph: on a first RED retake, the first result with effects starts with the retake note, on every line of the switch.
- Where: Before the switch, after the paragraph about the `SETTLED` marker. Change no line of the switch.
- When: After the common rule.
- Why: AC2. Each RED order enters through this file (`byState` in `ze-factory/domain/work-order/src/route.ts`). Some lines never reach the files below: a branch with GREEN commits ends as `blocked`, and the conflict, dispute and carried-tests lines have their own files.
- How: 1. Name the case by the common rule and link the holder file. 2. Say that the note is a `comment` effect with the marker `none`, placed before every other effect, also in a `blocked` result. 3. Say that a `needs-input` result holds no effect, so the note waits for the next result. 4. Keep it to about three sentences: the runner copies this file into each RED order, and `[SPR-01]` limits the size of that copy.

### ai-sdlc/responsibilities/sessions/report-a-hanging-session.md
- Who: the permitted author writes it. The process reviewer reads it as the supervisor.
- What: Cover a missing writer even when no session row is running. Distinguish the existing hanging-session report, an expired lease eligible for takeover and a late duplicate.
- Where: In the sweep's “When”, “Do” and “Do not” sections, beside “Do not free the claim.” Add the holder file under knowledge.
- When: After the common rule. Keep the existing running-session and silence cases.
- Why: AC1–3 and AC5. The supervisor observes the handoff. The runner owns the writes.
- How: 1. Make the missing-writer case an alternative to the running-session condition. Check the issue again against the holder rule. A missing session or ref alone proves no expiry. 2. In the existing sweep note name the issue, claim link, worker, expired lease and observed takeover or pending state. Report unavailable facts as unknown. Do not assign work, stop sessions, release manually or wait for the missing writer. 3. For W08 identify the displaced run and pushed head from evidence, keep the current holder and flag the duplicate in the same note. Check that the ordinary hanging-session path is unchanged.

### ai-sdlc/responsibilities/red/actualize-the-plan.md
- Who: the permitted author writes it. The process reviewer follows the first RED route.
- What: Establish the starting point and evidence of a first RED retake before applying the existing plan checks. Widen the When line to the retake.
- Where: The line “no test of it is written yet” in “When”, and the start of “Do”, before the read of `inputs/plan-changes.md`. Reference the common holder rule under knowledge.
- When: On the first RED path after a takeover, including a branch already pushed without a draft PR.
- Why: AC1–3 and AC5. The old claim's last beat, the plan Base and a later ready SHA can all differ from the branch tip. The present When line excludes a branch that already holds pushed tests.
- How: 1. Add to “When”: or you retook a first RED whose branch already holds pushed work. 2. Match the old claim, its expiry release and the new claim in `inputs/claim-markers.txt`. 3. Use the runner's prepared worktree and the full remote “Pushed head” from `inputs/branch.md`. Preserve the existing issue branch, including work already pushed. With confirmed absence record that nothing was pushed and use the runner's normal starting base. 4. On an unreadable or inconsistent input request an issue refresh before proceeding. Never treat a failed read as absence. 5. Place the retake note before the “Plan actualized” comment, or before the plan gap marker. Check that no old step, unpushed foreign work or stale SHA becomes the retake base.

### ai-sdlc/responsibilities/red/commit-the-tests.md
- Who: the permitted author writes it. The process reviewer checks the first RED push route.
- What: Place the retake note before a retake push even when commit and handoff are separate. Add the existing issue-comment operation and its read-back to the contract.
- Where: In “Do” beside “Add the effect `push` to the result” and in the changes and retry lines of the contract.
- When: At the first effect-bearing result for that retake, before any push.
- Why: AC2 and AC5. The commit step can supply the push before the handoff step.
- How: 1. Follow the common rule and add its note once, when the issue does not hold it. 2. Keep the single gated push after that note. 3. Check both separate and combined results. An input-only result carries no effects.

### ai-sdlc/responsibilities/red/hand-off-failing-tests.md
- Who: the permitted author writes it. The process reviewer checks the RED result contract.
- What: Require the retake note as an ordinary issue note, including when tests were already pushed. Keep the ready marker and its SHA distinct.
- Where: In “Do” by “Add the effect `push`” and the existing instruction allowing a note in its own comment. Retain the comment and retry contract.
- When: On first RED after takeover, check for the note in the current result and the issue. If absent, place it before any push, or before the ready comment when no push is needed.
- Why: AC2, AC3 and AC5. The runner's expiry marker names the run and has no field for the fetched branch head.
- How: 1. Recheck the takeover evidence even if earlier RED work exists. 2. Add the note of the common rule once. 3. Preserve the existing push, ready and swap order. A lost claim or refused push cannot produce a ready marker for that attempt. Check a retry and a moved head.

### ai-sdlc/responsibilities/red/finish-a-missed-hand-off.md
- Who: the permitted author writes it. The process reviewer checks the missed-swap route.
- What: Add the retake note before the swap when the run is a first RED retake. Without a retake the file still adds only the swap.
- Where: In “Do”, before the line of the effect `swap-state-label`. In the contract: a comment under “changes”, and the comments of the issue under “retry”. Reference the holder file under knowledge.
- When: The old run posted `RED READY`, its lease expired before the label swap, and the new run finishes that hand-off.
- Why: AC2. This path has no push and no new ready marker, so no other step writes the record.
- How: 1. Read the issue comments for a note that links the same expiry release. 2. When there is none, add the effect `comment` with the marker `none` as the first effect, then the swap with the row `red-handoff-swap-repair`. 3. Keep the rule against a new tests ready marker. The note is no stage marker, so `RED READY` stays the evidence of the repair row.

### ai-sdlc/responsibilities/any-stage/report-a-plan-gap.md
- Who: the permitted author writes it. The process reviewer checks the red route and the green route.
- What: Add the retake note as the first effect, for a first RED retake only.
- Where: At the start of “Do”, before “When the newest marker is already a plan gap”. Amend the words “add only the swap” of that line, so that a first RED retake adds the note and then the swap. Reference the holder file under knowledge.
- When: A first RED retake ends with a new plan gap, or it finishes a plan gap whose label move was missed.
- Why: AC2. A plan gap has no push, and the item leaves red with no ready marker of the new run.
- How: 1. Limit the step by its first words to the red state and the common rule, because GREEN reads this file too. 2. Order: the note, the plan gap marker when it is new, `convert-pr-to-draft` when a PR is open, the swap with the row `red-to-plan`. 3. Keep “Add no effect `push`”. Check that a green plan gap reads the same as before.

## Release record and execution

1. The supervisor's DL-279 handoff uses the runner. `ze-factory/domain/claims/src/candidate-check.ts` recognizes an expired claim even if the ref is gone. `ze-factory/domain/claims/src/candidate-walk.ts` calls `takeOverExpired` in `ze-factory/domain/claims/src/claim.ts`. After the fresh check the runner posts the old worker's `RELEASED` with the old run ID, stage, `lease-until=none` and `reason=lease-expired`. It clears only the applicable claim ref, then competes for its own claim. For legacy markers use the existing no-run matching rule and identify the specific comment. Leave the issue branch in place. A lost race gives way. No worker effect posts a claim or release.
2. **The record of AC2** is the runner marker plus one linked note on the same issue. The note starts with the words `First RED retake:`, which are no marker word. It names the old claim URL, worker, run if present, actual old `lease-until`, the release URL, the new claim URL and run, the branch name, and the full fetched starting SHA, or the confirmed branch absence and the base SHA. Match the release to the claim it actually ended. A subsequent live claim by that worker takes precedence. Do not infer a handoff merely from an old release somewhere in the history.
3. **One note for each retake, whichever way the run ends.** The note is the first effect of the first result of the retake that holds effects. So it stands before a push, a ready marker, a plan gap marker, a question, a filed decision or a swap. Before adding it, read the issue comments for a note that links the same release URL, and add no second one. When a retake ended with no result that held effects, the next red run adds the note for its own takeover, and says that the starting head of the run between is unknown when no evidence gives it.
4. A `{{url:<index>}}` reference in another body file counts the places of the effect list. The note at place 0 moves each later place by one.
5. **Difference from the owner answer on #1625.** [That answer](https://github.com/better-effect/effect/issues/1625#issuecomment-7436501993) says that the new worker “names that SHA in its CLAIM”. Now the runner writes the claim, and a worker may post no claim and no release. `releasedLine` in `ze-factory/domain/process-rules/src/markers.ts` has no head argument. `ze-factory/domain/claims/src/claim-start.ts` takes the initial claim head from a PR, which can be absent on first RED. The linked note carries the same SHA and links the claim. No manual marker edit, second release or substitute ready SHA. A new field on the automatic markers would need a runner change outside this process PR.
6. The director supplies trusted marker history and the remote branch read through `ze-factory/domain/work-order/src/inputs.ts`, `ze-factory/domain/work-order/src/inputs-collect.ts` and `ze-factory/domain/work-order/src/branch-inputs.ts`. For a failed read RED uses `needs-input` with an `issue` request for the current number and no effects, handled by `ze-factory/domain/work-order/src/input-requests.ts`. In the effect-bearing result RED uses `comment` on `issue` with marker `none` and a body file. `ze-factory/domain/work-order/src/result-schema.ts` accepts it and `ze-factory/domain/work-order/src/result.ts` checks the allowed effects from `ze-factory/domain/process-rules/src/transition-rows.ts`.
7. The note is accepted before each of these ends. This comes from a read of the code, not from a run. `checkComment` in `ze-factory/domain/effects/src/effect-check.ts` accepts the marker `none` in each state. `shaOrderProblems` in `ze-factory/domain/effects/src/transitions.ts` holds back only a marker with a SHA before a push. `planGapHandoff` in `ze-factory/domain/effects/src/plan-gap-handoff.ts` reads the row of the swap or the plan gap marker, so a note beside them changes nothing. `outcomeProblems` in `ze-factory/domain/effects/src/outcome-rules.ts` forbids a push in a `blocked` result, not a comment. The repair row `red-handoff-swap-repair` reads the newest stage marker, and a comment with no marker word is none.
8. The sweep uses its existing report in `ai-sdlc/responsibilities/sessions/write-the-sweep-note.md`, with no new worker effect or request.
9. W08 applies to work from a superseded run. The old run loses ownership and must stop writing to the item. The runner checks ownership again before effects and pushes in `ze-factory/domain/effects/src/effect-own.ts` and uses the gated push in `ze-factory/domain/effects/src/effect-push.ts`. If a late push landed, retain the commits, re-read ownership and the remote head, and have the rightful holder reconcile from that tip through the ordinary gates. No force push, branch deletion or resetting to the recorded SHA. The supervisor reports the duplicate without directing a session. Independent failure limits and the repeated-expiry sign in `ai-sdlc/common-knowledge/healing/signs.md` still apply. A missing writer alone adds no escalation.

Each way a first RED retake can end:

| End of the run | File that ends it | Place of the note |
| --- | --- | --- |
| Tests pushed, in one result or in two | `commit-the-tests.md`, `hand-off-failing-tests.md` | Before the push |
| Tests were already pushed, new ready marker | `hand-off-failing-tests.md` | Before the ready marker |
| `RED READY` stands, the swap was missed | `finish-a-missed-hand-off.md` | Before the swap |
| New plan gap | `report-a-plan-gap.md` | Before the plan gap marker |
| Plan gap stands, the label move was missed | `report-a-plan-gap.md` | Before the swap |
| Blocked: a question, or GREEN commits on a branch with no `RED READY` | `in-red.md` | Before the question or the filed decision |
| Conflict, dispute or carried tests | `in-red.md` | Before the first other effect |
| `needs-input`, or a stop with no effects | `in-red.md` | In the next result with effects, or by the next red run |

## Worked example and review checks

On 5 December 2026 the [03:07 UTC question](https://github.com/better-effect/effect/issues/1625#issuecomment-7430806949) reported expiry and an unlocated first RED writer. With that claim still newest and expired, the runner could release it and a new worker could retake from the fetched head of `issue-1625`. The [10:30 UTC answer](https://github.com/better-effect/effect/issues/1625#issuecomment-7436501993) referred to that expiry.

The [10:47 UTC RED report](https://github.com/better-effect/effect/issues/1625#issuecomment-7436700557) says the same writer, `sp-df-red-1625`, had already released and claimed again at **10:03 UTC**. A fresh check at 10:30 must protect that newer live lease. No deletion of `claim/red-1625`, second release or competing retake based on the 03:07 expiry. The report describes a fast-forward from `5c7a56d1` with no intervening expiry release or competing claim. That push is distinct from a push by a superseded run. The report supplies the resumption time. The director filtered the raw claim comments, so no exact second or new expiry is inferred.

| Manual review | Expected evidence |
| --- | --- |
| AC1, AC3 · Same claim just before effective expiry, then at expiry | Protect it while live. At expiry with no newer claim, the runner can take over. A beat extending the lease before the reread cancels that attempt. |
| AC1, AC3 · Missing writer with live lease, newer same-worker claim, stray release, failed read | Preserve ownership in each case. Retry unknown reads. Repeat expiry remains a healing signal, never authority to release a live claim. |
| AC2 · Existing first RED branch without a PR, then confirmed absent branch | The note links the exact expired lease and new claim to the remote SHA in the first case and records absence and base in the second. On a retry read back the note before posting. |
| AC2 · `RED READY` posted, lease expired before the swap | `finish-a-missed-hand-off.md` gives the note, then the swap. No new ready marker. A run that is no retake gives the swap alone. |
| AC2 · Retake finds a new plan gap, then a retake of a missed plan-gap move | The note is first in both. The second adds no second plan gap marker. No push in either. |
| AC2, AC5 · Plan gap in green | No note. The green steps read as before. |
| AC2 · Each other line of the switch in `in-red.md`, and a `blocked` end | The paragraph before the switch asks for the note in each. The table of ends above has a row for it. |
| AC2 · Concurrent takeover, interrupted release or late push | The runner resolves the race. A release already posted needs no duplicate. A leftover ref follows released-ref recovery. No push by the losing worker, no force push and no loss of commits. |
| AC4 · Process slot occupied or unknown | Apply the PR rule below. |
| AC5, AC6 · Review the complete diff | Check the eight texts together and require the process check and full PR checks to pass. |

No new spec case for these instructions. They govern how readers apply existing operations. Existing evidence to inspect includes ADMK-03–06 in `ze-factory/domain/process-rules/test/markers.spec.ts`, ADCL-05, ADCL-06, ADCL-13, ADCL-14, ADCL-22 and ADCL-53 in `ze-factory/domain/claims/test/claim.spec.ts`, BRI-04 and BRI-08 in `ze-factory/domain/work-order/test/branch-inputs.spec.ts`, PSH-02 in `ze-factory/domain/effects/test/push-class.spec.ts` and HSG-06 in `ze-factory/jobs/heal/test/signs.spec.ts`. These cover underlying operations. The wording and historical example require manual review.

## Process PR

The permission of a person comes first: see “Permission for the edits”. The merge by a person comes after the edit and does not replace that permission.

Follow `ai-sdlc/common-knowledge/scope/one-process-pr-at-a-time.md` and `ai-sdlc/responsibilities/green/open-the-pr-without-tests.md`. Check the slot at opening time. Only its author or a person may fold work into an existing process PR. For another author's known open process PR, open no second PR and use the prescribed dependency on its issue until it merges. If the worker lacks the list, use the documented fallback `process PR check: not done` in the PR body for the sweep to check. A person merges. No slot reservation or claim of current availability in this plan. The PR body links the answer of the person and repeats the eight declared paths.

## Readers and scope

- `ai-sdlc/common-knowledge/team-tools/runner.md`, `ai-sdlc/common-knowledge/claiming/runs-and-slots.md`, `ai-sdlc/common-knowledge/states/dimensions-of-an-item.md` and `ze-factory/docs/runner/effects-and-writes.md` retain the same holder path, identity and ownership checks.
- `ze-factory/docs/runner/claims.md` stays as it is, with one known difference. Its section “Write fence for a work branch” says that the agent that takes an item over starts from the last pushed commit in the claim marker. This plan starts from the fetched remote head. The two differ when a push landed after the last beat, or when the claim has `head=none`. The remote head is the one that DL-279 names. The file is no process path, so its change is separate work and not in this PR.
- `ai-sdlc/tasks/run-a-sweep.md` still invokes the same report. `ai-sdlc/responsibilities/sessions/name-a-stuck-run.md` keeps its observer-only role. `ai-sdlc/common-knowledge/claiming/worktree-and-pull-request-flow.md` retains the non-force-push rule.
- Readers of `in-red.md`: `ai-sdlc/routes/by-state.md`, `ai-sdlc/routes/in-plan-by-kind-of-issue.md`, `ai-sdlc/common-knowledge/states/transition-table.md`, `ze-factory/domain/process-rules/src/route-lines.ts` and `ze-factory/domain/work-order/src/route.ts` use its path or its switch. Neither changes.
- Reader of `finish-a-missed-hand-off.md`: `ai-sdlc/routes/in-red.md`. Its line of the switch stays.
- Readers of `report-a-plan-gap.md` in red: `ai-sdlc/routes/in-red.md`, `ai-sdlc/responsibilities/red/actualize-the-plan.md`, `ai-sdlc/responsibilities/red/commit-the-tests.md`, `ai-sdlc/responsibilities/red/write-the-backbone.md`, `ai-sdlc/responsibilities/red/accept-a-test-dispute.md`. They get the note through that file. In green or in each state: `ai-sdlc/tasks/check-a-change-in-green.md`, `ai-sdlc/responsibilities/green/replace-the-stubs.md`, `ai-sdlc/responsibilities/green/implement-a-change.md`, `ai-sdlc/responsibilities/green/commit-and-push.md`, `ai-sdlc/responsibilities/any-stage/answer-review-findings.md`, `ai-sdlc/responsibilities/work/write-the-result.md`, `ai-sdlc/common-knowledge/questions/a-gate-failure.md`, `ai-sdlc/common-knowledge/states/transition-table.md`. The green steps do not change.
- `ai-sdlc/responsibilities/red/fix-a-merge-conflict-in-red.md`, `ai-sdlc/responsibilities/red/prove-the-tests-fail.md` and `ai-sdlc/responsibilities/red-review/review-tests.md` retain the same plan check. `ai-sdlc/responsibilities/red/open-the-draft-pr.md`, `ai-sdlc/responsibilities/red/clean-up-tests.md` and `ai-sdlc/responsibilities/red/repair-a-test.md` retain their handoff targets and existing effect order.
- `packages/tools/repo-checks/test/agent-director-docs.spec.ts`, `ze-factory/domain/work-order/src/result-example.ts`, `ze-factory/domain/work-order/test/golden/red.txt` and `ze-factory/docs/runner/process-routes-scenarios.md` keep the same steps, allowed effects and marker lines. The scenario rows of a missed hand-off still describe the ordinary run, which is no retake.
- `ze-factory/domain/process-rules/test/state-pack-real.spec.ts` reads the real process files. `[SPR-01]` holds each order pack under `PACK_LIMIT`, and `[SPR-02]` needs `hand-off-failing-tests.md` in the RED pack. The new lines add bytes to that pack: run this spec on the final text. When it fails, shorten the added text. Do not raise the limit.
- No import, barrel, generated output, path or config change found necessary.

## Backbone and risks

- Backbone and system changes: none. No types, functions, gates or marker schema change.
- Hostile input, input forms and syntax shapes: none. No new code reads or parses inputs.
- Near misses and interruptions: covered by the table of ends and the manual checks above. No new runner state, start mode or write primitive.
- Unconverted files: none. These are Markdown process files. No conversion or changeset applies.
- Standards: ST-21 one concern in one process PR, ST-22 `docs(process)`, ST-46 clean-room wording, EA-01 preserve ownership safety and reuse existing checks, PC-053 order the decisions explicitly, PC-121 use precise role and lease names.
- Code review: verify the same-writer race and that each row of the table of ends reaches the note before any other effect. Check the sweep's missing-writer path is reachable without a running session and cannot take over itself. Check the permission marker before the diff.
- Dependencies: none. #1704 is decided and #1625 is historical evidence.

## Measurements

The director's `inputs/measurements.md` of round 2 supplies the Base. `inputs/plan-base-check.txt` ran on the round 1 body and exited 0: no listed file changed on main since `dc498b2f`, and the plan listed every reader of its five files. The three files that round 2 adds were read at the new Base. Their readers come from a search of that tree by file name. `inputs/changed-lint.txt` says that the check did not run, because the plan names no existing file that the lint reads. No patch was submitted. Project tests, changed lint and the full check did not run on the proposed text. At implementation require the director's process documentation check to report zero problems, `state-pack-real.spec.ts` to pass and all full checks to pass.
