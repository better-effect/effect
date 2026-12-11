# Process — how better-effect is built

This document says how work moves through the team: the roles, the labels, the tables of transitions (issue, PR and worker rows), claiming, reviews, gates and merging. `AGENTS.md` holds the hard rules every agent loads. The runbooks in `docs/agent-guide/runbooks/` say what each role does and name the rows of this document. What to build lives in the GitHub issues and in `docs/architecture/`.

## Contents

- [The team](#the-team)
- [Staffing](#staffing)
- [States and transitions](#states-and-transitions)
- [Issue table](#issue-table)
- [PR table](#pr-table)
- [Checks and merge-ready](#checks-and-merge-ready)
- [Worker table](#worker-table)
- [Pickable](#pickable)
- [Claiming](#claiming)
- [Pipeline per issue](#pipeline-per-issue)
- [5W1H](#5w1h)
- [Reviews and verdicts](#reviews-and-verdicts)
- [Owner questions](#owner-questions)
- [Follow-up work](#follow-up-work)
- [Code migration rules](#code-migration-rules)
- [Gates](#gates)
- [Worktree and pull request flow](#worktree-and-pull-request-flow)
- [Set-up](#set-up)
- [Open items (owner decides)](#open-items-owner-decides)
- [Why it is built this way](#why-it-is-built-this-way)

## The team

The team is a set of roles. A role is one job with one runbook in `docs/agent-guide/runbooks/`. Every runbook has the same five parts: trigger, pick and claim, steps, done, handoff. Sessions run on several machines and coordinate only through the issue tracker.

Work belongs to a role, never to the worker who started it. When a worker stops, or its lease expires, any free worker of the same role takes the work over.

Each role below has a short definition, its runbook, recommended models and its responsibilities, grouped like a RACI matrix:

- **Responsible:** the role does this work.
- **Accountable:** the role answers for this result. Each result has one accountable role.
- **Consulted:** another role asks this role before or during its work.
- **Informed:** the role learns the outcome.

The recommended models are a starting point, not a rule. The provisioner picks the models from the slots the team has, within the constraints of section "Staffing". Terms such as claim, lease, slot and frozen tests are defined in the [glossary](agent-guide/glossary.md).

### Owner

The person who decides what to build and settles every open question. Runbook: none. The owner's queue is the list of issues that wait on the owner.

- Responsible:
  - Answer owner questions.
  - Decide when a review keeps failing on a point only the owner can settle.
  - Merge the kinds of PR that only the owner may merge.
  - Set priorities and name the current goal.
  - Offer model slots to the team.
- Accountable: the specs and decisions.
- Consulted: by any role that cannot continue without a decision.
- Informed: of every issue that waits on the owner.

### Owner desk

Turns the owner's choices into tracker state. It never decides, never edits the specs, and never answers a question the owner did not answer. Runbook: `owner-desk.md`. Recommended models: Sonnet, DeepSeek.

- Responsible:
  - Record each owner answer on its issue and release the issue to the stage the answer names.
  - Close answered decision issues.
  - Prepare owner questions and file decision issues.
- Accountable: every owner answer is on the tracker.
- Informed: of each choice, by the owner.

### Provisioner

Decides which role runs in which slot. It finds the bottleneck stage and moves capacity there. It never writes code, reviews, merges, or answers an owner question. Runbook: `provisioner.md` (not written yet). Recommended models: Sonnet.

- Responsible:
  - Keep the list of slots: each team member's models and how many sessions each can run.
  - Assign roles to slots in the work order: first finish and merge the open PRs, then plan the P0 issues and get them merged, then P1, and so on.
  - Combine light roles in one session, for example the supervisor and the watchdog.
  - Find the bottleneck stage and move idle capacity to it, for example idle test writers to planning while planning is behind.
  - Respect the staffing constraints, above all the vendor rule for reviewers.
- Accountable: every slot runs the role that moves the current goal most.
- Consulted: by the supervisor, when a stage has more pickable work than its workers can take.
- Informed: of new and withdrawn slots, by the owner and the team members.

### Supervisor

Keeps the work moving. It routes, wakes, restarts, takes issues in and frees expired claims. It never writes code, reviews, merges, or answers an owner question. Runbook: `supervisor.md`. Recommended models: Sonnet.

- Responsible:
  - Take new issues into planning, by priority, without overfilling it.
  - Give an issue to a PR that has none.
  - Close an epic when all its issues are closed.
  - Escalate a review that keeps failing to the owner, when the reviewer did not.
  - Take back a merge that is no longer valid: a commit after the approval, or a PR that stopped being merge-ready.
  - Record an owner decision that only removes items from an approved plan.
  - Free the claims of workers that stopped, and restart those workers.
  - Name the role that must move each open PR, and wake an idle worker of that role.
  - Keep only one process PR open at a time.
- Accountable: every open issue and PR has a role that can move it.
- Consulted: by the provisioner, on where the work is stuck.
- Informed: of every comment on the work, because it reads the tracker on each pass.

### Watchdog

Checks that the team keeps moving towards the owner's current goal. It never writes code, never reviews, never merges and never answers an owner question. Runbook: `watchdog.md`. Recommended models: Sonnet.

- Responsible:
  - Take new issues into planning when the supervisor misses it.
  - Restart the supervisor and workers that have stalled.
- Accountable: progress towards the owner's current goal.
- Informed: of the supervisor's pass notes.

### Sync

Copies the specs from their master copy into the repository's read-only mirror, and tells the issues what changed. It never edits the master copy. Runbook: `sync.md`. Recommended models: Sonnet, DeepSeek.

- Responsible:
  - Open the PR that brings the mirror up to date.
  - Send an issue back to planning when a changed spec contradicts its plan.
  - File a new issue for work a spec describes and no issue covers.
  - Repair a sync PR that review sent back.
- Accountable: the mirror matches the master copy.
- Informed: by the code reviewer, when a sync PR comes back.

### Naming

Reads the public names that each merge added or changed, and asks the owner about names that compete. It never changes code or the vocabulary. Runbook: `naming.md`. Recommended models: `gpt-6-luna` with high reasoning.

- Responsible:
  - File one decision issue for each group of competing names.
  - File the follow-up issue when an answer changes the vocabulary.
- Accountable: each naming candidate reaches the owner once.
- Informed: by the owner desk, through the closed decision.

### Planner

Turns an issue into a plan that the test writer and the implementer can follow without guessing. Runbook: `planning.md`. Recommended models: Opus for an architecture plan (new modules, public APIs, cross-package changes), Sonnet or DeepSeek for an implementation plan.

- Responsible:
  - Write the plan and hand it to plan review.
  - Split an issue that is too large or has more than one concern.
  - Fix what plan review asks for.
  - Amend the plan when the implementer needs a file the plan does not list, or when a changed spec contradicts it.
  - Plan an existing PR that had no issue.
- Accountable: the plan.
- Consulted: by the implementer, when the change needs a file the plan does not list.
- Informed: of plan-review verdicts.

### Plan reviewer

Decides whether a plan is good enough to write tests from. Runbook: `plan-review.md`. Recommended models: another vendor than the planner's: `gpt-6-luna` (reasoning effort `high`) for a plan written on Opus or Sonnet, a Claude model for a plan an OpenAI model wrote ([#1843](https://github.com/better-effect/effect/issues/1843), [#2113](https://github.com/better-effect/effect/issues/2113)).

- Responsible:
  - Approve the plan, or send it back with findings.
  - Turn a point only the owner can settle into an owner question.
- Accountable: plan approval.
- Informed: when a plan is ready for review.

### Test writer (RED)

The RED half of test-driven development: writes the failing tests for one issue and nothing else. Runbook: `red.md`. Recommended models: Luna, Sonnet, DeepSeek.

- Responsible:
  - Write the failing tests, open the draft PR and hand it to the test reviewer.
  - Answer a dispute from the implementer: repair the test, or explain why it is right.
  - Repair a frozen test that turns out to be wrong.
  - Fix review findings, failed checks and conflicts on any PR in the RED stage.
- Accountable: the tests.
- Consulted: by the implementer, when it thinks a frozen test is wrong.
- Informed: of the test reviewer's verdicts.

### Test reviewer (RED review)

Decides whether the failing tests are the right tests, and freezes them. Runbook: `red-review.md`. Recommended models: another vendor than the test writer's: `gpt-6-luna` (reasoning effort `high`) for tests written on Sonnet or DeepSeek, Opus or Sonnet for tests written on Luna.

- Responsible:
  - Approve the tests and freeze them, or send them back with findings.
  - Turn a point only the owner can settle into an owner question.
- Accountable: test approval and the frozen tests.
- Informed: when tests are ready for review.

### Implementer (GREEN)

The GREEN half of test-driven development: writes the code that makes the frozen tests pass. It never writes or changes tests. Runbook: `green.md`. Recommended models: Sonnet, DeepSeek.

- Responsible:
  - Write the implementation, mark the PR ready and hand it to code review.
  - Raise a dispute when a frozen test is wrong.
  - Report a plan gap when the change needs a file the plan does not list.
  - Fix review findings, failed checks, conflicts with `main` and merge-queue ejections on any PR in the GREEN stage.
- Accountable: the implementation, and a PR that passes its checks and merges cleanly.
- Informed: of code-review verdicts, failed checks, conflicts and ejections.

### Code reviewer

The last check before the merge. It reviews the code, gives the verdict and adds a merge-ready PR to the merge queue. It never pushes to a branch. Runbook: `code-review.md`. Recommended models: another vendor than the implementer's: `gpt-6-luna` (reasoning effort `high`) for code written on Sonnet or DeepSeek.

- Responsible:
  - Approve the code, or send it back with findings.
  - Send a PR with a failed check, a conflict or an open review thread back to the implementer.
  - Add a merge-ready PR to the merge queue.
  - Send an ejected PR back to the implementer.
  - Report a PR that is over the size limit.
  - Turn a point only the owner can settle into an owner question.
- Accountable: code approval and the queue entry.
- Informed: when code is ready for review.

### Systems that act

- The merge queue runs the full check on each queued PR, then merges it or ejects it.
- The tracker closes the issue when its PR merges.

Not assigned yet: no role is responsible for a failed check or a conflict on a draft PR whose issue is still in planning, plan review or RED review.

## Staffing

Every session is continuous: it works, waits for work, and works again. A session holds one role or several. Roles with a scheduled check run that check inside their session on a fixed interval. The provisioner assigns roles to the slots the team offers.

| Constraint      | Rule                                                                                                                                                                                                                                                                                                         |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Other vendor    | A reviewer runs on a model from another vendor than the author of the work it reviews. When none is available, use the fallback of section "Reviews and verdicts" (DL-459).                                                                                                                                  |
| GPT models      | `gpt-6-luna` with reasoning effort `high` is the only GPT model for any activity, subagents included (#1843). Never start or wake another GPT model.                                                                                                                                                         |
| Two workers     | The test writer and the implementer of one issue are different workers.                                                                                                                                                                                                                                      |
| Combining roles | One session may hold several roles only if none of them reviews work that another of them writes.                                                                                                                                                                                                            |
| Model tier      | Architecture planning and plan review run on a top-tier model. Code review runs on a top-tier model or on a model recommended for review. The other roles run on a recommended-tier model or above. While `gpt-6-luna` is the only GPT model, it counts as top tier for plan review and code review (#2113). |
| Scheduled check | The supervisor checks every 5 minutes. The watchdog checks every 30 minutes. The naming pass runs every 15 minutes. The provisioner checks when slots change and when a stage stays the bottleneck.                                                                                                          |
| Worker id       | Each session has one worker id: `<login>/<machine>/<roles>-<slot>`. A subagent has no id and works under its parent's claim.                                                                                                                                                                                 |

While slots are limited ([owner decision DL-344](https://github.com/better-effect/effect/issues/2175)), the provisioner assigns every slot to getting open PRs merged: code review and the merge queue, conflicts, red CI, and the RED, GREEN and plan steps of issues with an open PR. No slot plans or plan-reviews an issue without an open PR until the open PRs are merged or the owner says otherwise. Two kinds of issue stay pickable during this pause ([owner decision DL-398](https://github.com/better-effect/effect/issues/2532)): every `priority:P0` issue, and every issue that an open PR waits on through a `Depends on` line. Pickable rule 4 does not change.

Review staffing ([#1843](https://github.com/better-effect/effect/issues/1843), [#2113](https://github.com/better-effect/effect/issues/2113)): five `gpt-6-luna` sessions do code review, `code-review-2` … `code-review-6`. They take `stage:code-review` and `stage:merge`, then `stage:red-review`, and no plan review or planning. Five `gpt-6-luna` sessions do plan review, `plan-review-1` … `plan-review-5`. A plan an OpenAI model wrote goes to a Claude plan reviewer. While PR review or plan review is pickable, at least 5 `gpt-6-luna` sessions run, with dogfood (#855 and its `Depends on` chain) and #1747 plans first. The slot `code-review-7` is retired.

A brief is one line: the worker id, the model, the roles, and "read `AGENTS.md` and the runbook of each role".

## States and transitions

An issue is always in one state, and the state says which role acts next. On the tracker a state is a label: `stage:<name>` for the work states, and `wait:owner` on top of any state when the owner must act. The issue, PR and worker tables below give the exact event, action and next state of every transition.

| State            | Label                      | Next states                         | Moved on by                            |
| ---------------- | -------------------------- | ----------------------------------- | -------------------------------------- |
| Backlog          | none                       | Plan                                | supervisor                             |
| Plan             | `stage:plan`               | Plan review                         | planner                                |
| Plan review      | `stage:plan-review`        | Test writing, Implementation, Plan  | plan reviewer, supervisor              |
| Test writing     | `stage:red`                | Test review, Implementation         | test writer                            |
| Test review      | `stage:red-review`         | Implementation, Test writing        | test reviewer, supervisor              |
| Implementation   | `stage:green`              | Code review, Test writing, Plan     | implementer                            |
| Code review      | `stage:code-review`        | Merge, Implementation, Plan         | code reviewer                          |
| Merge            | `stage:merge`              | Closed, Implementation, Code review | merge queue, code reviewer, supervisor |
| Waiting on owner | `wait:owner`, on any state | the state the owner's answer names  | owner, then owner desk                 |
| Closed           | none (the issue is closed) | none                                | the tracker, when the PR merges        |

### Backlog

A new issue that nobody works on yet.

- Comes from: sync (a spec describes work that no issue covers), the planner (the rest of a split issue), a review (a follow-up issue), or any role (a deferred item or an owner decision).
- Moves to Plan: the supervisor takes issues in by priority while planning has room.
- Never taken in: epics, decision issues and tracking pages.
- Owner-built work: when the issue body says the owner builds it, no role takes it in or claims it. The owner's PR closes it.

### Plan

The planner writes the plan in the issue body.

- Moves to Plan review: the plan is ready, or a verify-only or delivered issue has a `VERIFIED` comment (rows I43, I44; [DL-277](https://github.com/better-effect/effect/issues/1700), [DL-328](https://github.com/better-effect/effect/issues/2104)). The reviewer from another vendor reruns the check, and the issue closes without a PR.
- Moves on to Test writing or Implementation: a `PLAN GAP (DL-276)` for files that `changed-lint` found. The planner adds the files without a new plan round (row I42).
- Stays in Plan: the issue is too large or has more than one concern. The planner keeps the first part and files the rest to the backlog.
- Comes back from: plan-review findings, a plan gap reported by the implementer or the code reviewer, a changed spec, or a PR that had no issue.
- A PR in this state (an adopted PR, or one paused by a plan gap) with a failed check or a conflict: the planner fixes it.

### Plan review

The plan reviewer checks the plan.

- Moves to Test writing: approved, and the plan lists tests.
- Moves to Implementation: approved, and the plan has no testable behaviour.
- Moves back to Plan: changes requested, or a PR in this state has a failed check or a conflict (the supervisor sends it back).
- A point only the owner can settle: the reviewer files a decision issue that waits on the owner. The planner fixes the other findings meanwhile.

### Test writing

The test writer writes the failing tests and opens a draft PR.

- Moves to Test review: the tests fail for the right reason.
- After a dispute: the test writer repairs the test and moves to Test review, or rejects the dispute and moves back to Implementation.
- A failed check or a conflict on the draft PR: the test writer fixes it.

### Test review

The test reviewer checks the tests.

- Moves to Implementation: approved. The tests are frozen from here.
- Moves back to Test writing: changes requested, or the PR has a failed check or a conflict (the supervisor sends it back).

### Implementation

The implementer writes the code until the frozen tests pass.

- Moves to Code review: the tests pass, the local checks pass, and the PR is marked ready.
- Moves to Test writing: the implementer disputes a frozen test.
- Moves to Plan: the change needs a file the plan does not list, or `changed-lint` reports full-rule findings in a touched file the plan does not list (rows I37, I41). The PR stays open as a draft.
- Moves to Test review: GREEN carried a finished RED repair onto the PR branch (row I45, [DL-283](https://github.com/better-effect/effect/issues/1729)).
- Comes back from: code-review findings, a failed check, a conflict with `main`, an open review thread, a queue ejection, or a PR that stopped being merge-ready.

### Code review

The code reviewer checks a ready PR whose checks have finished.

- Moves to Merge: approved and merge-ready.
- Moves back to Implementation: changes requested, a failed check, a conflict, or an open review thread or comment.
- Moves to Plan: the change needs a file the plan does not list.

### Merge

The code reviewer adds the PR to the merge queue. The queue runs the full check.

- Moves to Closed: the queue merged the PR.
- Moves back to Implementation: the queue ejected the PR because of the PR, or the PR stopped being merge-ready.
- Stays in Merge: the queue ejected the PR for a reason outside it (the queue's own failure, or a PR ahead of it). The code reviewer queues it again once.
- Moves back to Code review: a commit landed after the approval.
- A PR only the owner may merge: it waits on the owner, who queues it.

### Waiting on owner

Sits on top of any state. Nobody picks the issue while it waits. It has two reasons only: a PR ready for the owner's own merge, or work that needs an owner ruling.

- Leaves when the owner answers: the owner desk records the answer and moves the issue to the state it names. An issue in Merge always goes back to Code review.
- There is no timeout. The owner's queue lists every waiting issue.

### In any state

- A changed spec contradicts the approved plan: sync sends the issue back to Plan.
- An owner decision changes the approved plan: if it only removes items, the state stays; anything else goes back to Plan review.
- A worker stops: the state stays. The supervisor frees the claim, and another worker of the same role continues.

### Other labels

- **Priority**, one per issue: `priority:hotfix` ranks above P0 ([owner decision DL-405](https://github.com/better-effect/effect/issues/2606)). It is work that breaks `main` or CI, or that blocks every worker. The owner names it, or intake sets it and the supervisor comments why. P0 is the owner's current goal and anything that breaks `main` or CI. P1 is work that unblocks many other issues. P2 is the default, and an issue without a priority counts as P2. P3 is parked. The naming pass sets P2 on the decisions it files (row I46).
- **Kind:** `epic` groups issues and closes when they all close. `kind:decision` is an owner decision, closed by the owner's answer, never by a PR. The naming pass files some of them (row I46). `kind:tracking` is a team page or a sync tracking issue.
- **System change** (`system-change`, [owner decision DL-419](https://github.com/better-effect/effect/issues/2721)): the change breaks a push gate that checks it, for example a kernel signature that the gates use. The planner sets the label and names the gate in the plan. The issue then uses the carry path in "Test repair" (row I45). No gate is skipped.
- **Scope** (`scope:*`) only groups issues. A PR carries no state label.

### Where each fact lives

| Fact                                           | Where it lives                                                         |
| ---------------------------------------------- | ---------------------------------------------------------------------- |
| the issue depends on another issue             | the `Depends on` line of the issue body                                |
| who works on the issue now, and until when     | the claim (a Git ref) and the newest claim comment with its lease      |
| which model wrote the plan, tests or code      | the handoff comment of that stage                                      |
| the review verdict, its round and its findings | the verdict comment                                                    |
| the tests are frozen, and at which commit      | a line in the PR body that the test reviewer writes                    |
| the code is approved at a commit               | the review status check on that commit                                 |
| why the owner must act                         | the newest owner question, escalation or ready-for-owner-merge comment |
| the implementer disputes a test                | the newest dispute comment                                             |
| the owner accepts a failed check               | an owner comment that names the check and the commit                   |
| the owner builds the issue                     | the delivery line of the issue body                                    |
| why the queue ejected a PR                     | the queue's removal event and its reason                               |

The runbooks give the exact comment markers. The [glossary](agent-guide/glossary.md) defines the terms.

## Issue table

One row per (state, event); where two rows could match, the row says which wins. "→" is the next state.

| Id  | State                                                                                                                               | Event                                                                                                                                                                                                                                                                                                                                                                                           | Action                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | →                                                                                   | Actor                         |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------- |
| I01 | backlog, work                                                                                                                       | intake pass, pickable `stage:plan` below the cap, no open dependency, not release or publish work                                                                                                                                                                                                                                                                                               | add `stage:plan`, and `priority:P2` if it has no priority (DL-254). Cap: keep at least 2 × active planners and at most 20 pickable `stage:plan` issues. At most 5 per pass. By priority, then `Depends on` order, then oldest first                                                                                                                                                                                                                                                                                                                  | plan                                                                                | supervisor                    |
| I39 | backlog, work                                                                                                                       | the issue body says the owner builds it                                                                                                                                                                                                                                                                                                                                                         | nothing: intake skips it and no role claims it. The owner's PR closes it                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | same                                                                                | supervisor                    |
| I02 | backlog, `epic` / `kind:decision` / `kind:tracking`                                                                                 | intake pass                                                                                                                                                                                                                                                                                                                                                                                     | nothing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | same                                                                                | supervisor                    |
| I30 | any                                                                                                                                 | an open PR closes no issue, or its issue has no stage (not a sync tracking issue whose newest marker is `SYNC RETURN`: sync owns it, "Kind switch, sync PR")                                                                                                                                                                                                                                    | create or attach the issue. `Closes #<n>` in the PR body. Comment `ADOPTED PR #<pr>`. The planner plans the PR's files. After plan review the author adopts the PR (P01 or P10)                                                                                                                                                                                                                                                                                                                                                                      | plan                                                                                | supervisor                    |
| I06 | plan                                                                                                                                | plan complete                                                                                                                                                                                                                                                                                                                                                                                   | `PLAN READY round=<r> planner=<id> model=<model>`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | plan-review                                                                         | planner                       |
| I07 | plan                                                                                                                                | estimate above 2000 added lines (deleted lines are free, DL-218; `.spec.ts` files not counted, DL-296; formatter-only re-indentation counted with `git diff -w`, [DL-223](https://github.com/better-effect/effect/issues/1309); a `Rename-only` commit that `pr-size` proves names-only is not counted, [#2426](https://github.com/better-effect/effect/issues/2426)), or more than one concern | keep the first slice in this issue. File the rest as backlog issues with `Depends on`. Re-plan                                                                                                                                                                                                                                                                                                                                                                                                                                                       | plan                                                                                | planner                       |
| I43 | plan, for a verify-only issue (it only reruns a stated check). Plan, red or green with no open PR of its own, for a delivered issue | verify-only: its dependencies are merged and the check reports no findings ([DL-277](https://github.com/better-effect/effect/issues/1700)). Delivered: another merged PR meets every acceptance criterion on `main` ([DL-328](https://github.com/better-effect/effect/issues/2104))                                                                                                             | comment `VERIFIED sha=<main sha> files=<n> command="<cmd>" findings=0`. For a delivered issue add `delivered-by=#<PR>` to that line, and give the evidence for each criterion. Move the stage label. Release. A verify-only check with findings left gets a normal one-PR plan (I06)                                                                                                                                                                                                                                                                 | plan-review                                                                         | the stage's worker            |
| I08 | plan-review                                                                                                                         | `APPROVED`, the plan lists RED files                                                                                                                                                                                                                                                                                                                                                            | verdict comment                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | red                                                                                 | plan reviewer                 |
| I09 | plan-review                                                                                                                         | `APPROVED`, the plan lists no RED files (no testable behaviour, Q110 D7)                                                                                                                                                                                                                                                                                                                        | verdict comment                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | green                                                                               | plan reviewer                 |
| I44 | plan-review, newest author marker `VERIFIED`                                                                                        | a reviewer from another vendor reruns the command and agrees. With `delivered-by`, the reviewer also checks each criterion on that sha. Wins over I08 and I09                                                                                                                                                                                                                                   | `VERDICT: APPROVED`. The reviewer removes the stage label. The supervisor pass closes the issue as completed. A disagreement is I10                                                                                                                                                                                                                                                                                                                                                                                                                  | closed                                                                              | plan reviewer, supervisor     |
| I48 | plan-review, the plan concludes "not needed"                                                                                        | the plan states the reason and the decision it rests on (a DL row or a merged event). A reviewer from another vendor (fallback DL-459) checks the reason and agrees. Wins over I08 and I09                                                                                                                                                                                                      | `VERDICT: APPROVED`. The reviewer removes the stage label. The supervisor pass closes the issue as not planned, with a link to the verdict. No PR ([owner decision DL-468](https://github.com/better-effect/effect/issues/2906)). A disagreement is I10                                                                                                                                                                                                                                                                                              | closed (not planned)                                                                | plan reviewer, supervisor     |
| I10 | any review stage                                                                                                                    | `CHANGES_REQUESTED`: at least one critical finding (DL-213), none of them `[decision]`, any round                                                                                                                                                                                                                                                                                               | verdict comment                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | the author stage (plan, red or green)                                               | reviewer                      |
| I11 | any review stage                                                                                                                    | `CHANGES_REQUESTED`, rounds 3 or 4, at least one `[decision]` finding                                                                                                                                                                                                                                                                                                                           | for each `[decision]` finding: a `kind:decision` issue with `wait:owner` and the `QUESTION`, added to this issue's `Depends on` line. Verdict comment. The author fixes the `[fix]` findings meanwhile                                                                                                                                                                                                                                                                                                                                               | the author stage                                                                    | reviewer                      |
| I12 | any review stage                                                                                                                    | `CHANGES_REQUESTED`, round 5 or later, at least one `[decision]` finding left (DL-213)                                                                                                                                                                                                                                                                                                          | `[decision]` findings as in I11. `NEEDS-HUMAN` comment: what keeps failing, the findings per round, one way out                                                                                                                                                                                                                                                                                                                                                                                                                                      | same + `wait:owner`                                                                 | reviewer                      |
| I32 | any review stage, no `wait:owner`                                                                                                   | the newest verdict is a `CHANGES_REQUESTED` of round 5 or later with a `[decision]` finding, and no `NEEDS-HUMAN` or `ANSWER` after it                                                                                                                                                                                                                                                          | `NEEDS-HUMAN` comment that names the missed escalation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | same + `wait:owner`                                                                 | supervisor                    |
| I38 | plan, plan-review or red-review, with an open PR                                                                                    | a check failed, or the PR conflicts with `main`                                                                                                                                                                                                                                                                                                                                                 | comment `CI RED <check>` or `MERGE CONFLICT`. From plan-review back to plan, from red-review back to red. In plan the planner fixes it in place                                                                                                                                                                                                                                                                                                                                                                                                      | plan (from plan or plan-review), red (from red-review)                              | supervisor                    |
| I13 | red, newest marker not `DISPUTE`                                                                                                    | RED commit pushed, spec fails for the right reason                                                                                                                                                                                                                                                                                                                                              | `RED READY round=<r> worker=<id> model=<model> sha=<sha>`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | red-review                                                                          | RED                           |
| I14 | red-review                                                                                                                          | `APPROVED`                                                                                                                                                                                                                                                                                                                                                                                      | verdict, P02                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | green                                                                               | RED reviewer                  |
| I18 | green                                                                                                                               | the planned change is done (pushed, or an adopted PR that already does what the plan says, with no new commit), spec passes, preflight green                                                                                                                                                                                                                                                    | P03 or P10. `GREEN READY round=<r> worker=<id> model=<model> sha=<sha>`                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | code-review                                                                         | GREEN                         |
| I15 | green                                                                                                                               | GREEN believes a frozen test is wrong                                                                                                                                                                                                                                                                                                                                                           | `DISPUTE` comment: the test, why it contradicts the criterion or spec, a 5W1H of the test change. Push work in progress. Release                                                                                                                                                                                                                                                                                                                                                                                                                     | red                                                                                 | GREEN                         |
| I45 | green                                                                                                                               | a finished local RED repair cannot be pushed only because of conflicts in GREEN-owned files, or the issue has `system-change` ([DL-419](https://github.com/better-effect/effect/issues/2721)), and GREEN carried it (section "Test repair", [DL-283](https://github.com/better-effect/effect/issues/1729))                                                                                      | comment `RED CARRIED sha=<sha> model=<RED author's model>`. Release                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | red-review                                                                          | GREEN                         |
| I37 | green or code-review (an approved plan)                                                                                             | the change needs a file the plan does not list (for example one added on `main` after the plan) and DL-256 does not cover it (Q172, [#1438](https://github.com/better-effect/effect/issues/1438); precedent #623, PR #867) and neither row I41 nor a DL-288 one-line addition covers it                                                                                                         | comment `PLAN GAP: <files> — <why the change needs them>`. Keep the branch and PR (convert it to draft). Release the claim. The planner amends the plan, plan review runs fresh, RED re-baselines (a new `RED READY`, and red review writes the new `RED-SHA`, P02), and GREEN finishes on the same PR                                                                                                                                                                                                                                               | plan                                                                                | GREEN or code reviewer        |
| I41 | red, red-review, green or code-review (an approved plan)                                                                            | `changed-lint` reports full-rule findings in a touched file the plan does not list ([DL-276](https://github.com/better-effect/effect/issues/1698)). Wins over I37                                                                                                                                                                                                                               | comment `PLAN GAP (DL-276): <files>`. Keep the branch and PR (draft). Release the claim                                                                                                                                                                                                                                                                                                                                                                                                                                                              | plan                                                                                | the stage's worker            |
| I42 | plan, newest marker `PLAN GAP (DL-276)`                                                                                             | the planner adds the files                                                                                                                                                                                                                                                                                                                                                                      | add each file to the plan as a conversion file with its 5W1H. Comment `PLAN FILES ADDED (DL-276): <files>`. No plan-review round. If the conversion takes the PR over 2000 added lines, file it as its own issue that merges first and put it on `Depends on`                                                                                                                                                                                                                                                                                        | red when an added file is frozen or the gap came from red or red-review, else green | planner                       |
| I16 | red, newest marker `DISPUTE`                                                                                                        | RED agrees and pushes a new RED commit                                                                                                                                                                                                                                                                                                                                                          | `DISPUTE ACCEPTED`, `RED READY`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | red-review                                                                          | RED                           |
| I17 | red, newest marker `DISPUTE`                                                                                                        | RED disagrees                                                                                                                                                                                                                                                                                                                                                                                   | `DISPUTE REJECTED` with the criterion that requires the test                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | green                                                                               | RED                           |
| I19 | code-review                                                                                                                         | a check failed (section "Checks and merge-ready"), and the PR is not `DIRTY`                                                                                                                                                                                                                                                                                                                    | comment `CI RED <check>`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | green                                                                               | code reviewer                 |
| I20 | code-review                                                                                                                         | the PR conflicts with `main` (`DIRTY`, wins over I19)                                                                                                                                                                                                                                                                                                                                           | comment `MERGE CONFLICT`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | green                                                                               | code reviewer                 |
| I35 | code-review                                                                                                                         | `APPROVED`, merge-ready checks 1 and 3 pass, and check 4 or 5 fails (an unresolved review thread, an unanswered PR comment or a standing "Request changes" review). The reviewer decides this before P04 and never reads `review/verdict` for it                                                                                                                                                | comment `NOT READY: <threads and comments>`. P04 sets `review/verdict` to `pending` on the head, replacing an earlier `success`. Not a new verdict round. Never `wait:owner`                                                                                                                                                                                                                                                                                                                                                                         | green                                                                               | code reviewer                 |
| I21 | code-review                                                                                                                         | `APPROVED`, merge-ready, and not an owner-merge exception (section "Checks and merge-ready")                                                                                                                                                                                                                                                                                                    | verdict, P04                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | merge                                                                               | code reviewer                 |
| I22 | code-review                                                                                                                         | `APPROVED`, it is an owner-merge exception (section "Checks and merge-ready"), and it is merge-ready                                                                                                                                                                                                                                                                                            | verdict, P04, `READY FOR OWNER MERGE sha=<head>` with the check results (section "Checks and merge-ready")                                                                                                                                                                                                                                                                                                                                                                                                                                           | merge + `wait:owner`                                                                | code reviewer                 |
| I23 | merge (with or without `wait:owner`)                                                                                                | the PR head is not the approved sha (wins over I33 and I34)                                                                                                                                                                                                                                                                                                                                     | comment `MERGE WITHDRAWN: new commit <sha> after approval`. Remove `wait:owner` only if the newest marker is `READY FOR OWNER MERGE`                                                                                                                                                                                                                                                                                                                                                                                                                 | code-review                                                                         | supervisor                    |
| I33 | merge + `wait:owner`, newest marker `READY FOR OWNER MERGE`, head still approved                                                    | the PR is one agents may merge (I21's condition)                                                                                                                                                                                                                                                                                                                                                | remove `wait:owner`. Comment `MERGE WITHDRAWN: agents may merge it (AGENTS.md section 5)`                                                                                                                                                                                                                                                                                                                                                                                                                                                            | code-review                                                                         | supervisor                    |
| I34 | merge, head still approved                                                                                                          | it is no longer merge-ready: a check failed without an owner acceptance, the PR is `DIRTY`, a review thread is unresolved, a PR comment is unanswered, or a "Request changes" review stands                                                                                                                                                                                                     | comment `MERGE WITHDRAWN: <the failed checks of merge-ready>`. Remove `wait:owner` only if the newest marker is `READY FOR OWNER MERGE`                                                                                                                                                                                                                                                                                                                                                                                                              | green                                                                               | supervisor                    |
| I40 | merge                                                                                                                               | the queue ejected the PR for a reason outside it (the queue's own failure, or a PR ahead of it failed), head unchanged, first ejection of this head (wins over I24)                                                                                                                                                                                                                             | queue it again when the queue is empty (P05). Comment `QUEUE RETRY <reason>`. A second ejection of the same head is I24                                                                                                                                                                                                                                                                                                                                                                                                                              | merge                                                                               | code reviewer                 |
| I24 | merge                                                                                                                               | the merge check failed, `gh` reports a conflict, or the queue ejected the PR (P06)                                                                                                                                                                                                                                                                                                              | comment `MERGE CHECK FAILED <target>`, `MERGE CONFLICT` or `QUEUE EJECTED <job>`                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | green                                                                               | code reviewer                 |
| I25 | merge                                                                                                                               | the PR is merged                                                                                                                                                                                                                                                                                                                                                                                | GitHub closes the issue (`Closes #<n>`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | closed                                                                              | GitHub                        |
| I03 | any                                                                                                                                 | a worker needs an owner decision, or the spec is unclear or wrong                                                                                                                                                                                                                                                                                                                               | First the self-settle check of section "Owner questions" ([DL-461](https://github.com/better-effect/effect/issues/2888)). A gate failure in files that match `origin/main` first gets the merge steps of section "Gates" ([DL-445](https://github.com/better-effect/effect/issues/2826)). Then `QUESTION` comment (section "Owner questions"), add `wait:owner`, push work in progress, release the claim, take another issue                                                                                                                        | same + `wait:owner`                                                                 | the worker                    |
| I04 | any + `wait:owner`, work; newest marker `QUESTION` or `NEEDS-HUMAN`                                                                 | the owner's choice is relayed                                                                                                                                                                                                                                                                                                                                                                   | `ANSWER` comment. Link the decision's `kind:decision` issue, filing it (closed) only if none exists yet. Remove `wait:owner`. Move the stage as the answer says. An issue in `stage:merge` always goes to `stage:code-review`, where code review re-checks readiness                                                                                                                                                                                                                                                                                 | the stage the answer names. From merge: code-review. Otherwise same                 | owner desk                    |
| I05 | `kind:decision` + `wait:owner`                                                                                                      | the owner's choice is relayed                                                                                                                                                                                                                                                                                                                                                                   | `ANSWER` comment. Remove `wait:owner`. Close the issue. Comment the `ANSWER` link on each issue whose `Depends on` names it                                                                                                                                                                                                                                                                                                                                                                                                                          | closed                                                                              | owner desk                    |
| I26 | any stage                                                                                                                           | a claim ends without its worker: its `lease-until` is past, or a first RED branch has had `UNCLAIMED BRANCH` on the issue for 60 minutes with no `CLAIM`. No `RELEASED` names that claim yet. No earlier `reason=lease-expired` for this issue and stage                                                                                                                                        | a claim ref: delete it. A first RED branch: keep it, and first stop its writer. Find the thread of the `CLAIM`'s worker id, interrupt it and read it back until it shows no running turn. Then fetch `issue-<n>` again. If there is no `CLAIM`, or the thread cannot be found or confirmed stopped, do not end the claim: row I03 to the owner instead. Post `RELEASED stage=<stage> worker=<id> lease-until=<the CLAIM's lease-until, or none> reason=lease-expired`, plus `head=<sha of issue-<n>, fetched after the stop>` for a first RED branch | same                                                                                | supervisor                    |
| I27 | any stage                                                                                                                           | as I26, but an earlier `reason=lease-expired` for this issue and stage names a different claim                                                                                                                                                                                                                                                                                                  | as I26, plus a `NEEDS-HUMAN` comment                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | same + `wait:owner`                                                                 | supervisor                    |
| I28 | plan-review, red, red-review, green or code-review                                                                                  | a synced doc contradicts the plan                                                                                                                                                                                                                                                                                                                                                               | `SYNC <handoff>: <doc> § <heading> changed — <why>`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | plan                                                                                | sync                          |
| I29 | none                                                                                                                                | a synced doc describes work that no issue covers                                                                                                                                                                                                                                                                                                                                                | create the issue from `.github/ISSUE_TEMPLATE/1-issue.md` with its source and labels, no stage                                                                                                                                                                                                                                                                                                                                                                                                                                                       | backlog                                                                             | sync                          |
| I46 | a public declaration added or changed on `main`                                                                                     | the naming pass finds a group of competing names with no issue for its naming key                                                                                                                                                                                                                                                                                                               | file the decision issue, with `NAMING-KEY:` as the first body line, its `QUESTION` (section "Owner questions"), `kind:decision`, `wait:owner`, `priority:P2` and one `scope:*` label. At most ten per pass                                                                                                                                                                                                                                                                                                                                           | `wait:owner`                                                                        | naming                        |
| I47 | closed `kind:decision` with a naming key and no `NAMING-HANDLED` comment                                                            | naming pass                                                                                                                                                                                                                                                                                                                                                                                     | read the `ANSWER`. If it changes the vocabulary and no issue has `Naming-follow-up: <key>`, file one follow-up issue. Comment `NAMING-HANDLED follow-up=#<n>` or `follow-up=none`                                                                                                                                                                                                                                                                                                                                                                    | closed                                                                              | naming                        |
| I36 | red, red-review, green or code-review (an approved plan)                                                                            | a new owner decision changes the approved plan                                                                                                                                                                                                                                                                                                                                                  | comment `PLAN AMENDMENT (<DL>)` on the issue: the decision, then the plan items it deletes. Deletion only: no new review round, the stage stays. Any addition or change: the amended plan goes back to review                                                                                                                                                                                                                                                                                                                                        | same (deletion only), plan-review (anything else)                                   | supervisor or the plan author |
| I31 | `epic`                                                                                                                              | every sub-issue (or checklist item) is closed                                                                                                                                                                                                                                                                                                                                                   | close the epic                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | closed                                                                              | supervisor                    |

Kind switch, sync PR (its tracking issue carries `kind:tracking`, `sync.md`): every row that would move it to green (I10, I19, I20, I24, I34, I35) posts its comment as usual (I10: the verdict on the PR), then posts `SYNC RETURN <row>: <the marker, or for I10 a link to the verdict>` on the tracking issue and removes the stage label instead of setting `stage:green`. `SYNC RETURN` is the one marker the sync role looks for. It repairs the same PR and puts `stage:code-review` back. I30 skips a tracking issue whose newest marker is `SYNC RETURN`. Its review needs no plan (`code-review.md`, step 2).

```mermaid
stateDiagram-v2
    direction LR
    [*] --> plan: I01 intake, I30 orphan PR
    plan --> plan_review: I06
    plan_review --> red: I08
    plan_review --> green: I09 no RED files
    plan_review --> plan: I10, I11, I38
    red --> red_review: I13, I16
    red_review --> green: I14
    red_review --> red: I10, I11, I38
    green --> red: I15 DISPUTE
    red --> green: I17
    green --> code_review: I18
    code_review --> green: I10, I11, I19, I20, I35
    code_review --> merge: I21, I22
    merge --> code_review: I04, I23, I33
    merge --> green: I24, I34
  merge --> merge: I40 queue retry
  green --> plan: I37 plan gap
  green --> plan: I41 changed-lint gap
  plan --> green: I42 files added
  plan --> plan_review: I43 verified
  plan_review --> [*]: I44 verified
  green --> red_review: I45 RED carried
  code_review --> plan: I37
    merge --> [*]: I25
    green --> plan_review: I36 plan amendment with additions
    note right of code_review
        wait:owner can sit on any stage (I03, I12, I22, I27, I32)
        and stops every pick until it is removed (I04, I05; I23, I33, I34 for a merge hand-off).
    end note
```

## PR table

A PR's state is GitHub's own facts: draft or ready, CI, mergeable, `review/verdict` on the head sha, and the `RED-SHA:` line.

| Id  | PR state                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Event                                                                                                                  | Action                                                                                                                                                                                                                                                                                                                                                                                                                      | →                    | Actor                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ---------------------------------------------- |
| P01 | none, or an adopted PR (I30)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | first RED commit pushed                                                                                                | a change to a process doc while another open PR changes one: open no PR, apply P11's `Depends on` and hand off. Else, no PR: open a draft PR (title is the issue title, body starts `Closes #<n>`, failing test names, gate results). Adopted PR: push the RED commit to its branch, convert it to draft, add the same body lines                                                                                           | draft                | RED                                            |
| P10 | none, or an adopted PR without `RED-SHA` (I30). The plan lists no RED files (I09)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | first GREEN commit pushed, or the preflight passed on an adopted head that already does what the plan says (no commit) | a change to a process doc while another open PR changes one: open no PR, apply P11's `Depends on` and hand off. Else, no PR: open it ready with the title, `Closes #<n>` and the gate results, and no `RED-SHA` line. Adopted PR: add the gate results to its body, mark it ready. The `frozen-tests` gate refuses a `RED-SHA` that is already on `main`, and without one it passes only when the PR changes no frozen path | ready                | GREEN                                          |
| P02 | draft or ready                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | RED approved (I14)                                                                                                     | write `RED-SHA: <sha>` in the body, replacing an older line. The frozen paths are locked to it                                                                                                                                                                                                                                                                                                                              | same, frozen         | RED reviewer                                   |
| P03 | draft or ready                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | GREEN done (I18)                                                                                                       | mark a draft ready. Refresh the preflight results in the body                                                                                                                                                                                                                                                                                                                                                               | ready                | GREEN                                          |
| P04 | ready                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | code verdict posted                                                                                                    | `review/verdict` on the head sha, replacing any earlier state: `success` for `APPROVED` when merge-ready checks 4 and 5 pass. `pending` (description `NOT READY`) for `APPROVED` when check 4 or 5 fails (I35), also on a re-check of a head whose status was `success` or `pending`. `failure` for `CHANGES_REQUESTED`. Only `success` counts for merge-ready check 2                                                      | same, with status    | code reviewer                                  |
| P09 | open, more than 2000 added lines (generated code excluded: the `linguist-generated=true` paths of `.gitattributes`, read with `git check-attr`, [DL-258](https://github.com/better-effect/effect/issues/1477). `.spec.ts` files not counted, [DL-296](https://github.com/better-effect/effect/issues/1954). Deleted lines are free, DL-218. A `Formatter-only: true` commit counted with `git diff -w`, [DL-223](https://github.com/better-effect/effect/issues/1309). A `Rename-only` commit that `pr-size` proves names-only is not counted, [#2426](https://github.com/better-effect/effect/issues/2426)) | review                                                                                                                 | a mechanical finding                                                                                                                                                                                                                                                                                                                                                                                                        | same                 | the reviewer                                   |
| P05 | merge-ready without any owner-accepted failure; issue in `stage:merge`, no `wait:owner`, not an owner-merge exception                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | the merge queue is on `main` ([DL-255](https://github.com/better-effect/effect/issues/1432))                           | `gh pr merge <pr> --auto --match-head-commit <head>` (the queue refuses `--squash`) (or the queue API) adds it to the queue. Comment `QUEUED sha=<head>`. Release the code-review claim. No merge lock                                                                                                                                                                                                                      | queued               | code reviewer                                  |
| P06 | queued (P05 or P07), in a repository with a merge queue                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | the queue ejected it ("Queue state" in section "Checks and merge-ready". Awaiting enrollment is not this row)          | row I24 (`QUEUE EJECTED <reason>`). If the issue has `wait:owner` and its newest marker is `READY FOR OWNER MERGE`, remove `wait:owner`: that hold was only for the merge. A newer `QUESTION` keeps it                                                                                                                                                                                                                      | open, issue in green | code reviewer; the supervisor when it finds it |
| P07 | merge-ready, a named owner-merge exception (section "Checks and merge-ready"), issue in `stage:merge` + `wait:owner`, newest marker `READY FOR OWNER MERGE sha=<head>`                                                                                                                                                                                                                                                                                                                                                                                                                                       | the owner merges                                                                                                       | re-check all five merge-ready checks (any failure is I34), then add the PR to the merge queue as in P05 (DL-255)                                                                                                                                                                                                                                                                                                            | queued               | owner                                          |
| P08 | open                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | supervisor pass                                                                                                        | name the mover: the role of its issue's stage (code review also for a red or `DIRTY` PR still in `stage:code-review`, I19/I20), or the owner when `wait:owner`. Wake that worker if idle. Owner items in #730                                                                                                                                                                                                               | same                 | supervisor                                     |
| P11 | open, changes a process doc (`AGENTS.md`, `CLAUDE.md`, `docs/process.md`, `docs/agent-guide/**`, `.claude/**`, `.gemini/**`), and an older open PR already does. Only hand-written files count. A path marked `linguist-generated=true` (read with `git check-attr`) does not take the slot ([owner decision DL-462](https://github.com/better-effect/effect/issues/2890))                                                                                                                                                                                                                                   | supervisor pass                                                                                                        | close the newer PR with the comment `ONE PROCESS PR: closed until #<older PR> merges; fold the change into it, or reopen this PR after it merges` (owner, 3 Dec 2026 12:32). Keep its branch. Add `Depends on #<older PR's issue>` to its issue, so it is not pickable (Pickable rule 4) and the supervisor names no mover for it. Its return is row P12                                                                    | closed               | supervisor                                     |
| P12 | closed by P11 (its `ONE PROCESS PR` comment)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | supervisor pass: the PR it waited for is merged or closed, and no other open PR changes a process doc                  | remove the `Depends on` line P11 added to its issue (so Pickable rule 4 no longer blocks it, also when the older PR closed unmerged and its issue stays open). Reopen the PR. Move its issue to `stage:green` from whatever stage it had. Comment `ONE PROCESS PR: reopened #<pr>`. The GREEN author merges `origin/main`, runs the preflight and hands off (I18)                                                           | open, issue in green | supervisor                                     |

## Checks and merge-ready

- **Expected checks** on a PR head: `CI` (the pull-request workflow) and `frozen-tests` (#795). The code reviewer also runs `node --conditions=@better-effect/source tools/scripts/check-tests-frozen.ts <frozen base> --committed` itself. The frozen base is the `RED-SHA`, or `$(git merge-base origin/main HEAD)` for a PR without one (row P10).
- **Checks finished**: every expected check has reported on the head and none is pending. **A check failed**: any check on the head, required or not, failed, except `review/verdict`, which the review itself writes.
- **Merge-ready** ("fully ready", owner, 3 Dec 2026 12:31, the one guard of rows I22, I34, I35, P05, P06, P07), all on the current head:
  1. every expected check passed and no check failed ("A check failed" above, the same rule as row I19). For an owner merge only, a failed check also counts as passed when the owner commented `OWNER ACCEPTS <check> sha=<head>` for that check on that head.
  2. a `VERDICT: APPROVED` for this head and `review/verdict` success on it.
  3. the PR is ready and not `DIRTY`.
  4. zero unresolved review threads, from anyone, bots included. Count every page: `gh api graphql --paginate -f query='query($endCursor:String){repository(owner:"better-effect",name:"<repo>"){pullRequest(number:<pr>){reviewThreads(first:100,after:$endCursor){nodes{id isResolved} pageInfo{hasNextPage endCursor}}}}}' --jq '.data.repository.pullRequest.reviewThreads.nodes[]|select(.isResolved==false)|.id'`. The check passes only when this command exits `0` and prints nothing. A non-zero exit (a failed page, a GraphQL error) fails the check and never counts as zero.
  5. no unanswered PR comment or review body: each one that asks a question or requests a change has a later reply that answers it. And no formal "Request changes" review stands: `gh pr view <pr> --json reviewDecision --jq .reviewDecision` exits `0` and does not print `CHANGES_REQUESTED` (DL-400).
- **Queue state** ([DL-255](https://github.com/better-effect/effect/issues/1432), only in a repository with a merge queue), read from the PR itself: `gh api graphql -f query='query{repository(owner:"better-effect",name:"<repo>"){pullRequest(number:<pr>){state headRefOid mergeQueueEntry{state} timelineItems(last:50,itemTypes:[ADDED_TO_MERGE_QUEUE_EVENT,REMOVED_FROM_MERGE_QUEUE_EVENT]){nodes{__typename ... on AddedToMergeQueueEvent{createdAt} ... on RemovedFromMergeQueueEvent{createdAt reason beforeCommit{oid}}}}}}}'`. The **attempt start** is the time of the newest `VERDICT: APPROVED` comment for the current head (for an owner merge, the newest `READY FOR OWNER MERGE sha=<head>` if it is later). Only events after it count, so a removal from an earlier attempt never counts.
  - **Queued:** `mergeQueueEntry` is set.
  - **Ejected:** the PR is open, `mergeQueueEntry` is null, the head is still the approved sha (a new head is row I23), and after the attempt start there is an `AddedToMergeQueueEvent` followed by a later `RemovedFromMergeQueueEvent`. Only this is row P06.
  - **Awaiting enrollment:** no `AddedToMergeQueueEvent` after the attempt start. It is not an ejection: the code reviewer (P05) or the owner (P07) still queues it.
- **Owner-merge exceptions** ([owner decision DL-211](https://github.com/better-effect/effect/issues/1057), there is no path list). Only these PRs wait for the owner's merge (row I22); every other PR merges the normal way (row I21):
  1. DL-183: the development live-registry PR of #466.
  2. DL-186: the Zephyr Cloud deploy configuration of `apps/website`, the workflow that publishes benchmark results, and anything that touches secrets or repository settings.
- **`READY FOR OWNER MERGE sha=<head>`** lists the result of each of the five checks above (check names and states, verdict and round, mergeable state, unresolved-thread count, unanswered-comment count, review decision). There is no merge lock (DL-255): the owner adds the PR to the merge queue (row P07).

## Worker table

Owner decision Q47 (2 Dec 2026). "Restart with fresh context" means a new turn that gets only the worker's brief. On each pass the supervisor applies W08 first, then W04–W07 to the sessions that remain.

| Id  | State                                                                                                               | Event                                                     | Action                                                                                                                                                                                                                                                                          | →                  | Actor                               |
| --- | ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ----------------------------------- |
| W01 | worker                                                                                                              | a pass starts                                             | `git fetch origin`, pick (section "Pickable"), claim, work                                                                                                                                                                                                                      | working            | worker                              |
| W02 | worker                                                                                                              | the pass found no work                                    | hold no claim, `sleep 180`, next pass                                                                                                                                                                                                                                           | waiting            | worker                              |
| W03 | worker                                                                                                              | 30 minutes in a row without work                          | end the turn with `IDLE <role> <worker id> since <UTC time>`                                                                                                                                                                                                                    | idle               | worker                              |
| W04 | thread waiting on a tool, an approval or a question (any duration), or running with activity in the last 15 minutes | supervisor pass                                           | none. A wait longer than 15 minutes goes into the log                                                                                                                                                                                                                           | same               | supervisor                          |
| W05 | thread running, not waiting (W04), and no activity for 15 minutes or more                                           | supervisor pass                                           | interrupt it. Restart it with fresh context. Free its expired claims (I26, I27)                                                                                                                                                                                                 | running            | supervisor                          |
| W06 | thread completed with an `IDLE` line                                                                                | its stage has pickable work, or FLEX applies              | wake it with fresh context (FLEX: with "run `planning.md` until your own stage has pickable work")                                                                                                                                                                              | running            | supervisor                          |
| W07 | thread failed, interrupted, or completed without an `IDLE` line. Not retired by W08                                 | supervisor pass                                           | free its claims (`RELEASED … reason=worker-dead`). Restart it with fresh context                                                                                                                                                                                                | running            | supervisor                          |
| W08 | two live sessions with one worker id (two threads, or live `CLAIM` comments with that id from two worktrees)        | supervisor pass                                           | keep the session the supervisor started, otherwise the older one. Tell the other to finish its pass, release its claims and stop. Log `DUPLICATE ID <id> retired <thread>`. A retired session is never restarted. A replacement, if staffing needs one, gets the next free slot | one session per id | supervisor                          |
| W09 | all sessions                                                                                                        | every session stopped at once (for example a usage limit) | when capacity returns, a person restarts the provisioner, and the provisioner restarts the other sessions with fresh context. The supervisor's first pass frees the expired claims (I26)                                                                                        | running            | provisioner (a person if none runs) |
| W10 | worker                                                                                                              | the tracker refuses writes (a rate limit)                 | push the work in progress. Wait the time the tracker names, then post again. Never retry in a loop, and space the posts out. Extend the lease when the tracker allows it, else let the claim expire                                                                             | same               | worker                              |

## Pickable

This section applies to the stage roles: planner, plan reviewer, test writer, test reviewer, implementer and code reviewer. The other roles act on a schedule or a trigger (section "The team").

An issue is pickable for a role when all of these hold:

1. it is open and has that role's `stage:*` label (code review: `stage:code-review` or `stage:merge`).
2. it has no `wait:owner`.
3. nobody holds a live claim for that stage (section "Claiming" says when a claim is live).
4. every issue on its `Depends on` line is closed. One exception: the author stages (plan, red, green) ignore an open `kind:decision` issue that row I11 or I12 added, so `[fix]` work goes on. Review stages never ignore it.
5. code review only: the PR is ready and its checks have finished (section "Checks and merge-ready"). A missing or pending expected check means not pickable yet.

Order ([owner decision DL-254](https://github.com/better-effect/effect/issues/1425)), one order for every role: first the issues that have an open PR (review them, fix them, resolve conflicts, queue the merge-ready ones), then the issues without one. Within each of the two groups: by priority, `priority:hotfix` → `priority:P0` → `P1` → `P2` → `P3` (no label counts as P2). A hotfix issue comes before every other item: finish the step in hand, then take it. Within a level: `Depends on` order, then the oldest. Nothing else sorts: not the stage (`stage:merge` and `stage:code-review` are equal), not who worked on the issue before. A runbook's list of candidates (your sent-back issues, your issues free again, new issues) only says what to look at; all of them are sorted by these keys.

**A pause on new work** ([owner decision DL-286](https://github.com/better-effect/effect/issues/1735)). When the owner pauses new work, only new claims on issues without an open PR stop, except the P0 issues the owner names. Filing follow-up, tool-gap, decision and enforcement issues stays allowed (`AGENTS.md`, section 6).

**Finish before start.** A stage role takes a new issue (one without an open PR) only when no open PR has work that this role may do. That work is:

- fix a failed check, a conflict with `main` or a queue ejection,
- answer review findings or a dispute,
- review tests or code that wait for review,
- queue a merge-ready PR,
- plan, test or build an issue that the PR waits on through a `Depends on` line (DL-398).

A worker that finds such a PR takes it, even when another worker started it. The test writer and the implementer may also take each other's repair work on a PR whose tests they did not write. New issues wait until every open PR is either moving or waiting on the owner.

```sh
gh issue list -R $R --state open --limit 500 --label "<stage label>" --search "-label:wait:owner sort:created-asc" --json number,title,body
```

## Claiming

All agents may share one GitHub account, so an assignee or a comment cannot be a lock. The lock is a Git ref created through the GitHub API, which refuses to create a ref that exists. Commands are in `AGENTS.md`, section 4.

- Claim ref: `claim/<stage>-<n>`. First RED run: creating the work branch `issue-<n>` is the claim, and the same branch carries the work to the merge.
- A plan with no RED files: GREEN claims `claim/green-<n>` and creates `issue-<n>` from `origin/main` if it does not exist. A retake reuses the branch. The PR carries no `RED-SHA` (row P10). Its frozen base is `$(git merge-base origin/main HEAD)`, so the PR's own changes must hold no frozen path.
- A second RED run on the same issue (a retake, a `DISPUTE`, a sent-back review) claims with `claim/red-<n>`, because `issue-<n>` exists already.
- An adopted PR (I30) keeps its head branch: wherever a runbook says `issue-<n>`, use that branch. Its RED run claims `claim/red-<n>` (there is no first-RED branch claim), checks out that branch and follows P01. GREEN on an adopted PR follows P10 while it has no `RED-SHA`, otherwise P03. When the adopted PR already does what the plan says, GREEN adds no commit: it runs the preflight and hands off.
- The claim comment is for people and for the lease: `CLAIM stage=<stage> worker=<login>/<machine>/<slot> model=<model id> lease-until=<UTC ISO time>`.
- Lease: 60 minutes, extended by editing the comment at least every 30 minutes.
- Release: the worker deletes its claim ref at handoff, when blocked, and when it stops, and posts `RELEASED stage=<stage> worker=<id> lease-until=<its CLAIM's lease-until> reason=<handoff|blocked|stopped>`. A first RED claim has no ref to delete. `RED READY` or that `RELEASED` ends it. GitHub deletes the work branch after the merge.
- A claim is live while its ref exists. A first RED claim is live from the moment `issue-<n>` exists until `RED READY`, a `RELEASED` that names it, or the supervisor's I26 with the writer confirmed stopped. An expired lease alone does not end it. A RED retake (`claim/red-<n>`) waits until the first RED claim is no longer live. A first RED branch with no `CLAIM` comment gets `UNCLAIMED BRANCH issue-<n> <UTC>` from the supervisor. After 60 minutes the supervisor evaluates row I26. I26 ends a first RED claim only when it can name the writer (its `CLAIM`) and confirm that writer stopped. Otherwise (no `CLAIM`, no thread, no confirmation) it is row I03 to the owner, and the claim stays live until `RED READY`, a `RELEASED` that names it, or the owner's `ANSWER`. Once I26 has ended a first RED claim, a `CLAIM stage=red` the creator posts later does not make it live again. Before every push the first RED worker re-reads the issue. If `UNCLAIMED BRANCH` or a `RELEASED … reason=lease-expired` for stage red is newer than its branch creation, it stops and pushes nothing.
- **Write fence for `issue-<n>`.** Pushes are never forced, so GitHub accepts a push only on top of the branch head the worker built on. I26 on a first RED claim runs only after the supervisor has stopped the original worker and confirmed it has no running turn, so no push of that worker is still on its way. I26 then writes the fetched head into its comment (`head=<sha>`), and a RED retake starts from it. Any RED worker whose push is rejected as not a fast-forward, or a retake that finds `origin/issue-<n>` past the recorded `head=<sha>` with a commit it did not make, stops, pushes nothing and asks (row I03). This second guard catches a worker that was not stopped as it should have been.
- Expired leases: rows I26 and I27. Only the supervisor frees them.

## Pipeline per issue

Each author step is followed by a review from another vendor (rows I06–I25). What each RED and GREEN step may write:

| Stage   | Concern                                                                          | Reads                                                                                                                                 | Writes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Must not touch                             |
| ------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `RED`   | acceptance criteria and upstream behaviour → failing better-effect spec (DL-216) | the issue, upstream Effect tests for the unit (behaviour only, described in our own words: clean room), its ledger rows, the API spec | `packages/<pkg>/test/<module>.spec.ts`: one `it('[B-id] …')` per behaviour with a plain-words title. An `@upstream:<file>:<line>` or `@D-xx` reference goes into that title or the ledger row, never into a comment. No header comment and no feature file. Type declarations and stub `src` exports with final signatures that throw `notImplemented()`, only in `src` or `tools/scripts/*.ts` files the plan lists for RED (see "RED scope" below). The spec compiles and **fails**                                       | implementation logic                       |
| `GREEN` | make the spec pass                                                               | the spec (read-only), the plan's 5W1H                                                                                                 | any non-frozen path in the approved plan's per-file list, each with its 5W1H block, including `tools/scripts/**`, root configs, `package.json` scripts, `packages/*/rslib.config.ts` and `project.json`. Beyond the list only the two DL-256 changes (an EA-04 move-only split, stale generator output). A file the change needs that the plan misses is row I37, except a conversion file (row I41) and a DL-288 one-line addition. Any other file needs a `QUESTION` first. Commits `feat(<pkg>): <module>` or `fix(...)` | every frozen path (`AGENTS.md`, section 3) |

Scaffold and tooling issues without upstream behaviour use the same RED → GREEN split. The cases come straight from the issue's acceptance criteria.

Each behaviour is described once, in its spec ([owner decision DL-216](https://github.com/better-effect/effect/issues/1089)). There is no BDD text: no `*.feature.md` file and no spec header comment. Code, tests and tools carry only the comments `AGENTS.md` section 2 allows: a `// workaround: <link>`, a tool directive with a reason, and the one `/** */` block a public export may carry (DL-217).

**RED scope (owner decisions Q42 and Q43, 2 Dec 2026).** RED may add or change type declarations, and stub function bodies that throw `notImplemented()`, under `src/` or in `tools/scripts/*.ts` (Q43), but only in files the approved plan lists for RED, each with a 5W1H line. RED adds no real logic. GREEN replaces every stub. When those declarations change a public API, RED also commits the regenerated API report (the Nx `api-report-write` target, no hand edits) and a changeset, both listed in the plan (DL-367). The `no-stubs` check lists every `notImplemented()` left in `packages/*/src` or `tools/scripts`. It warns everywhere, and fails in the merge queue and at the GREEN handoff (Q97). The frozen-tests rule still covers test files only (including `tools/scripts/test/**`), so GREEN may and must edit those `src` and `tools/scripts/*.ts` files. A stub calls the kernel's `notImplemented(): never` ([owner decision DL-276](https://github.com/better-effect/effect/issues/1698), #1697): `return notImplemented();`, or, for a stub with parameters, a constant typed with the final signature (`export const load: (id: string) => Promise<string> = notImplemented;`). Every project, `tools/scripts` included, imports it: `import { notImplemented } from '@better-effect/kernel'` ([owner decision DL-293](https://github.com/better-effect/effect/issues/1903)). **Passing cases ([owner decision Q86, 2 Dec 2026](https://github.com/better-effect/effect/issues/476#issuecomment-7352936867)):** a RED PR may also hold test cases that already pass, but only when each has `[regression]` in its test name and guards behaviour the change could break, and the PR still has at least one failing case for each new behaviour. red-review treats an unlabelled case that passes at RED as a finding. A file a repo generator writes (a path with `linguist-generated=true`, `generator=` and `gate=` in `.gitattributes` on `main`) never counts as out of RED scope; `red-scope` fails other RED files unless they are test files, `packages/*/src` files, `tools/scripts/*.ts` files, changesets or one-line additions under DL-288 ([owner decision on #628, 7 Dec 2026](https://github.com/better-effect/effect/issues/2475)).

**One-line additions** ([owner decision DL-288](https://github.com/better-effect/effect/issues/1738)). A one-line addition that follows an existing written convention (an ignore entry like its neighbours, an exact clean-room allow entry under DL-220 or DL-287) joins the RED or GREEN file list without a new plan round. The handoff names the line and the convention, and the stage's reviewer checks it. A change of behaviour or of an acceptance criterion still needs the planner.

**Test move ([owner decision DL-228](https://github.com/better-effect/effect/issues/1355)).** A pure test move (a spec split) is a RED-only issue: no implementation follows. The RED review verifies that case ids and titles match before and after, and that bodies are unchanged apart from indentation, then rows I14 and P02 as usual. GREEN changes no file: it runs the preflight, marks the PR ready and hands off to code review (rows I18, P03), as in "Test repair" step 6. **Converted split ([owner decision DL-275](https://github.com/better-effect/effect/issues/1599)):** a file that is both unconverted and over the EA-04 limit is converted and split in the same PR, never moved raw first. Source and spec are separate PRs, and the spec PR depends on the source PR. In the spec PR, RED review checks that case ids, titles, observable outcomes and the passing-test count are unchanged. Helper bodies may change while they are converted. New files pass the full rule set from creation, with no exemption.

**Tool move ([owner decision DL-342](https://github.com/better-effect/effect/issues/2167)).** When a tool moves into `packages/tools/<tool>` (DL-322), its own issue updates the frozen specs that run or import it in its RED commit. GREEN moves the source. A separate split issue only splits the updated specs. No compatibility wrapper stays at the old path (DL-180).

**Test repair (owner decision Q75, 2 Dec 2026, a standing rule).** Some bugs live inside a frozen path: a spec, a test helper or a fixture (for example under `tools/scripts/test/**` or `packages/*/test/**`). GREEN may not touch those, so RED fixes them alone:

1. The plan lists only RED files and says "test repair (Q75)". Its GREEN list is empty.
2. RED commit 1 (`test(<pkg>): <what> red`) adds a failing case that shows the bug. CI is red on purpose.
3. RED commit 2 (`test(<pkg>): <what>`) fixes the bug. Every case passes.
4. If no test can reproduce the bug (for example runner speed), RED makes one commit, and the plan names the evidence (a CI log, a measurement).
5. RED review reviews as usual: commit 1 fails for the right reason, commit 2 passes, and the fix is the one the plan describes. `RED-SHA` is the last RED commit.
6. GREEN changes no file: it runs the preflight, marks the PR ready and hands off to code review.

**Cleanup repair** ([owner decision DL-330](https://github.com/better-effect/effect/issues/2108)). A cleanup repair is a test repair (Q75) for a change in a frozen path that changes no behaviour. RED makes one commit, with no new test and no failing commit first, so steps 2 to 4 do not apply. The PR body shows what the cleanup removes (for example a `grep` with no hit left), and the same spec names and the same passing count before and after. RED review checks that evidence. GREEN changes no file. A bug in a frozen path still needs a failing commit first, then the fix.

**Rename repair ([owner decision DL-359](https://github.com/better-effect/effect/issues/2263)).** A pure rename changes a name and no behaviour, for example `messageId` to `messageID` (DL-308) or a `*Ms` name to its unit-free form (DL-168). It is one commit by one worker, with no RED/GREEN split:

1. The plan says "rename repair (DL-359)" and lists every old and new name. It has one file list for the one worker. Its RED and GREEN lists are empty.
2. The worker renames every reference with the TypeScript language-service rename, never by hand. The rename covers `src`, specs, test helpers, doc samples and the `vocabulary.json` row.
3. The worker regenerates the API reports and adds the changeset.
4. The commit carries one trailer per name: `Rename-only: <old> -> <new>`.
5. The PR body proves the rename changed nothing else:
   - the spec titles are the same before and after (`rstest list`, diffed);
   - the passing count is the same;
   - the diff holds only the listed names, the API reports and the changeset.
6. A reviewer from another vendor checks the proof (row I14), and the PR goes on to code review and merge as usual.
7. The `frozen-tests` gate accepts the commit only when its `Rename-only` trailers explain every changed token in the frozen files (#2262).
8. The `pr-size` gate does not count the added lines of a commit whose `Rename-only` trailers explain every changed token (the same proof as step 7), so a large rename is not counted ([#2426](https://github.com/better-effect/effect/issues/2426)). A commit that fails the proof counts every added line, and the gate output names the first extra token.

A rename that also changes behaviour is not a rename repair. Split it: the rename repair first, then the behaviour change through RED and GREEN.

**GREEN carries RED commits** ([owner decision DL-283](https://github.com/better-effect/effect/issues/1729)). When a finished local RED repair cannot be pushed only because of conflicts in GREEN-owned (not frozen) files, GREEN takes RED's commits onto the PR branch unchanged, resolves the conflicts in its own files, runs the preflight, pushes and hands off to RED review (row I45). A fresh RED reviewer from another vendor checks that the frozen paths equal RED's commits and writes the new `RED-SHA` (rows I14, P02) before code review. GREEN never edits a frozen path.

**System change** ([owner decision DL-419](https://github.com/better-effect/effect/issues/2721)). An issue with the label `system-change` uses the same carry path from its first RED commit:

1. RED commits its specs locally and runs them. RED does not push.
2. RED posts the failing run and the commit SHA on the issue, then hands off to GREEN.
3. GREEN takes RED's commits unchanged, adds the implementation, runs the full preflight and pushes both.
4. A fresh RED reviewer from another vendor checks that the frozen paths equal RED's commits and writes `RED-SHA` (rows I14, P02) before code review.

No gate is skipped. `--no-verify` stays forbidden ([DL-380](https://github.com/better-effect/effect/issues/2475)).

## 5W1H

Mandatory for every file in a plan, for every review finding, and for every `QUESTION` that proposes a change.

```
### <path>[:<line>]
- Who:   which role makes the change (RED / GREEN) and which reviews it
- What:  exports, test cases or edits (names + signatures)
- Where: package, Nx project + tags, allowed imports (relative `.ts` paths inside a package; `@better-effect/<pkg>` across packages)
- When:  depends on which issues; preconditions (e.g. RED sha exists); order within the PR
- Why:   trace — acceptance criterion, B-ids, DL-ids, G8 row (PC-xx / EA-xx / ST-xx), spec section
- How:   numbered steps, edge cases, acceptance command (e.g. `pnpm nx test core -- test/op.spec.ts`)
```

## Reviews and verdicts

- A verdict is one comment (on the issue for plans, on the PR for RED and code):

  ```
  VERDICT: APPROVED | CHANGES_REQUESTED
  ROUND: <n>
  stage=<plan-review|red-review|code-review> round=<n> reviewer=<worker id> model=<model id> author-model=<model id> sha=<head sha or "-">
  ```

  followed by the findings. Each finding: `path:line`, the G8 row or acceptance criterion it breaks, and a 5W1H fix. From round 3, each critical finding starts with `[fix]` or `[decision]`. A non-critical finding is one line marked `[follow-up #<n>]` in any round.

- **Reviewer fallback** ([owner decision DL-459](https://github.com/better-effect/effect/issues/2884)). The reviewer runs on a model from another vendor than the author. When no such reviewer is available, a Grok or DeepSeek reviewer does the review. As the last resort, the same model reviews. The `model=` field of the verdict names the reviewer model, so the fallback is visible. The supervisor uses this fallback. It does not leave a review stage waiting.

- Verdicts are comments only ([owner decision DL-400](https://github.com/better-effect/effect/issues/2586)). No reviewer posts a formal GitHub "Approve" or "Request changes" review: one account cannot approve its own PR, and GitHub keeps a PR out of the merge queue while a "Request changes" review stands. The code reviewer sets a commit status on the PR head:

  ```sh
  gh api repos/better-effect/effect/statuses/<head sha> -f state=success -f context=review/verdict -f description="APPROVED round <r> by <model id>"
  ```

  `state=failure` for `CHANGES_REQUESTED`. A status belongs to one commit, so any new push needs a new review. Branch protection requires `review/verdict`. This is trust-based: any agent on the account could set it, and only the runbooks keep authors from doing so. GitHub Apps with separate author and reviewer identities are the later hardening.

- **An old "Request changes" review** ([owner decision DL-400](https://github.com/better-effect/effect/issues/2586)). When the code reviewer posts `VERDICT: APPROVED` and a formal "Request changes" review of an older commit still stands, the reviewer dismisses it before the merge-ready checks. A review of the head commit is never dismissed.

  ```sh
  gh api --paginate repos/better-effect/effect/pulls/<pr>/reviews --jq '.[] | select(.state == "CHANGES_REQUESTED" and .commit_id != "<head sha>") | .id'
  gh api -X PUT repos/better-effect/effect/pulls/<pr>/reviews/<review id>/dismissals -f event=DISMISS -f message="superseded by VERDICT: APPROVED ROUND <n> at <sha>"
  ```

- **Critical and non-critical findings** ([owner decision DL-213](https://github.com/better-effect/effect/issues/1063), plan review, RED review and code review alike). Only a critical finding blocks approval:
  1. a correctness bug in behaviour the change adds or touches.
  2. security: secrets, permissions, untrusted input, supply chain.
  3. failing CI or tests, or a weakened gate. A new comment that `AGENTS.md` section 2 does not allow, or a new feature file, weakens the DL-216 gate, until its lint rule lands ([owner decision DL-216](https://github.com/better-effect/effect/issues/1089)).
  4. an acceptance criterion not met. A new public export without its doc page and runnable sample (in the same PR or a linked issue), or a broken sample, is one ([owner decision DL-217](https://github.com/better-effect/effect/issues/1121)).
  5. a `[decision]` finding (list below, row I11 or I12).

  Everything else is non-critical: style, naming nits, refactors, edge-case hardening no acceptance criterion asks for, docs wording, test polish, performance ideas. The reviewer files ONE follow-up issue that lists them (section "Follow-up work": scope labels, no stage, linked from the PR and the issue), marks each `[follow-up #<n>]` in the verdict, and gives `APPROVED` when no critical finding is left. The approved work then goes on by the normal rows (I08 or I09, I14, I21 or I22).

- **Round number:** the earlier verdicts of the same stage plus one. For RED review, count only the verdicts after the newest `PLAN READY`.
- Rounds ([owner decision Q106, 3 Dec 2026](https://github.com/better-effect/effect/issues/762), DL-184). These rules apply to plan review, RED review and code review alike.
  - **Rounds 1 and 2** work as before.
  - **From round 3:**
    - every round is a fresh reviewer session, from another vendor than the author (fallback: DL-459, above).
    - the verdict carries `ROUND: <n>`.
    - every critical finding is marked `[fix]` or `[decision]`. A non-critical one is marked `[follow-up #<n>]` (DL-213).
    - the reviewer raises only earlier findings that are still unfixed, problems introduced by the latest change, and new correctness or security bugs. Anything else becomes a follow-up issue (section "Follow-up work").
  - **A finding is a `decision` only when it needs one of these.** Everything else is a `fix`.
    1. Public API that no approved spec, DL row or naming-audit row covers, or a change to decided behaviour.
    2. A name that is not settled by the DL-157 order, the G4 Vocabulary or the names already decided.
    3. Scope: dropping or rewriting an acceptance criterion. Adding work is not a decision, and neither is moving work to a tech-debt follow-up issue. Rewording an acceptance criterion is **not** a decision when the planner, the reviewer and the criterion's author agree, and the rewording does not drop or weaken what the criterion protects ([owner decision DL-227](https://github.com/better-effect/effect/issues/1340)). Record it in the issue as `AC REWORD: AC-n · old: … · new: … · agreed: planner <login>, reviewer <login>, author <login> · protects: unchanged`, and add one line to #731. Disagreement, or dropping work, stays an owner decision.
    4. Adding or upgrading a dependency, or a licence outside DL-167.
    5. Philosophy: a G8 row, the clean room, or JS-first defaults (DL-66).
    6. Risk:
       - (a) weakening a gate, allow-list, budget, lint rule or test.
       - (b) changing what `AGENTS.md`, a gate script in `tools/scripts/` with its allow-list, or a CI workflow enforces or allows. Formatting, or wording with the same meaning, is not a risk, and neither is enforcing an existing owner decision through a lint rule, CI check or process rule (DL-219).
       - (c) security: tokens, secrets, permissions, network, untrusted input, supply chain.
       - (d) irreversible actions: a release or publish, a history rewrite, deleting data, repository settings.
       - (e) reversing a DL, Q or S decision.
       - (f) a clean-room overlap that needs an allow entry.
  - **A `decision` finding:** row I11.
  - **A dispute:** when the author disputes a finding, the next fresh reviewer rules on it.
  - **Round 5 and later:** only non-critical findings left means `APPROVED` as above. A `[decision]` finding left is row I12 (`wait:owner`). Critical `[fix]` findings go back to the author (row I10).
- Authors handle findings before new work: fix, push, reply on each review thread with the commit sha and resolve it (owner, 3 Dec 2026 12:31), set the stage label back to the review stage. An author who disagrees with a finding answers with a 5W1H counter-proposal once and leaves the thread open. The next fresh reviewer decides and resolves it.
- A reviewer's `APPROVED` is invalid while any review thread that reviewer's rounds raised is unresolved (owner, 3 Dec 2026 12:31). The reviewer resolves a thread it reopened only when the fix is right.
- Every re-review is a fresh session that receives the PR link and the earlier findings.

## Owner questions

- **Self-settle first** ([owner decision DL-461](https://github.com/better-effect/effect/issues/2888)). Before a `QUESTION`, search `AGENTS.md`, this document, your runbook and the D1 mirror in `docs/architecture/` for a rule that decides the case. When a rule decides it, do these steps:
  1. Post `SETTLED by <rule id>: <the step you take>` on the issue.
  2. Apply the rule. For example, move the stage, add `Depends on` or file a hotfix issue.
  3. Continue. Do not add `wait:owner`.
- **Audit of `SETTLED` comments** (DL-461). The supervisor lists the `SETTLED` comments of each pass in #731. The owner desk audits them. A wrong `SETTLED` gets a correction comment and a follow-up issue.
- **A gate failure** in files that match `origin/main` first gets the merge steps of section "Gates" ([owner decision DL-445](https://github.com/better-effect/effect/issues/2826)). Only a failure that stays after them can lead to a `QUESTION`.
- The issue is the only home of a question (row I03, row I11 for a review `[decision]` finding). A `QUESTION` comment holds, in this order:

  ```
  QUESTION
  Blocks: <what cannot continue>
  Rules checked: <rule ids>. None decides this because <reason>.
  Gate failure: merged origin/main <sha>, failure persists
  Options (ranked by AI legibility first, DL-235):
    A <…>
      AI: <one line: can an agent reading only the types, error name, lint message and doc page pick the right action?>
    B <…>
      AI: <…>
  Recommendation: <option and why>
  5W1H: <of the change you propose>
  ```

  The `Rules checked` line is required in every `QUESTION` (DL-461). The `Gate failure` line is required in a question about a gate failure (DL-445). Leave it out in other questions.

- **AI first** ([owner decision DL-235](https://github.com/better-effect/effect/issues/1377)). Options are ranked first by AI legibility, then by other criteria. The test: an agent that reads only the types, the error name, the lint message and the doc page picks the right action without extra context. The criteria: names state the situation, distinct types make the compiler force handling, each name has one meaning, and anything the agent must look up has a doc page. Each option has a one-line `AI:` note.
- **Order** ([owner decision DL-254](https://github.com/better-effect/effect/issues/1425)). Owner questions are prepared and listed in the work order: `priority:hotfix` → `priority:P0` → `P1` → `P2` → `P3`, then `Depends on` order, then age.

- The owner works through `gh issue list -R $R --label wait:owner` with his Claude chat; #730 is a view of the same list. His chat writes each decision to Drive (D1 `DL-<n>` where it is a decision). The owner desk posts the `ANSWER` and removes `wait:owner` (rows I04, I05). The next sync brings the Drive change into the repo.
- Every owner decision is its own `kind:decision` issue (Q106), linked from the issue that asked it and from the `ANSWER`.
- **Every decision is enforced** ([owner decision DL-219](https://github.com/better-effect/effect/issues/1129)). When the decision issue is filed, it also gets its enforcement, and the decision issue links it. Where a tool can check the decision, that is a lint-rule or CI-check issue, filed as a sub-issue of the master lint epic #872, which holds every lint-rule issue (DL-197). Where no tool can check it, it is a process-doc change in the next process PR. The owner desk does this for the decisions it records, the supervisor for any decision still without enforcement. A process PR that only writes down owner decisions takes the normal review and merge (DL-211); the owner does not review it.

## Follow-up work

Every deferred, follow-up or tech-debt piece of work is filed as its own GitHub issue ([owner decision Q106](https://github.com/better-effect/effect/issues/762), DL-184). That includes work promised in an `ANSWER`, a plan, a review or a PR. A note in a comment is not enough.

- Write the new issue from `.github/ISSUE_TEMPLATE/1-issue.md`, with a scope label, as a sub-issue of its epic, and with a link back to its source.
- Comment `Follow-up filed: #<n>` on the source issue.
- Moving work into such an issue is never an owner decision.

## Code migration rules

This is the one place for these rules. The planning, plan-review, RED, RED-review, GREEN and code-review runbooks say what each role does with them.

- **Convert-on-touch starts after #980 and #877 merge** ([owner decision DL-224](https://github.com/better-effect/effect/issues/1318)). Until then, a plan lists the unconverted files it touches, converts nothing and adds no `Depends on` for them. New files follow every rule on main. The `changed-lint` gate switches on with the kernel (#1421). A PR it blocks waits for #1421, then merges `origin/main` and reruns the preflight.
- **Every new lint rule or feature lands with a sweep issue under its epic** (DL-224). The sweep converts existing code later. Work that touches old files is never blocked by it.
- **Convert on touch** ([owner decision Q114, DL-193, #857](https://github.com/better-effect/effect/issues/857); from the merge of #980 and #877, DL-224). A PR that edits a file not yet converted converts the whole file in the same PR, so the file passes every rule (Q113, DL-192, #856: the full rule set on changed files). The changed-files full lint is the gate. The conversion counts toward the PR size (its added lines, DL-218), except in a `.spec.ts` file, which is not counted (DL-296). If it would take the PR over the size limit, the file's dogfood child issue (epic #855), or else a new conversion issue, is pulled forward and merged first, and the feature issue names it on its `Depends on` line. An open PR that touches an unconverted file its plan does not list converts it too. The planner adds the file without a new plan round (rows I41, I42, [owner decision DL-276](https://github.com/better-effect/effect/issues/1698)). New files pass every rule from the start and never join `pending`. A spec change is still a RED commit.
- **Scope** ([owner decision Q115, DL-194, #859](https://github.com/better-effect/effect/issues/859)). Library code, tests (specs and test helpers) and `tools/scripts` are all in scope. Converting a touched test file is RED work, because test files are frozen for GREEN. RED review checks it. Where a test runner forces raw code, the planner raises a `QUESTION`. Nobody widens the border. The `tools/scripts` group converts last, in the order of epic #855. Within it, gate scripts convert one at a time, each with its gate kept green.
- **Convert with our own tools** ([owner decision Q116, DL-195, #860](https://github.com/better-effect/effect/issues/860)). In a dogfood child (epic #855), before any hand edit, the converting agent runs `better-effect check --fix` on the child's target files (step 1), then `better-effect check --fix --agent=codex` (or `--agent=claude`). Both tool steps must exist first: a dogfood child's plan names `check --fix` step 1 (#698) and the agent step (#1143) on its `Depends on` line until they are merged. The child keeps one commit per step: the step-1 output, the agent-step output, then the hand edits. The PR body links the first hand-edit commit (or says there is none). The child PR body carries `DOGFOOD: findings=<n> fixed-by-tool=<n> fixed-by-agent-step=<n> fixed-by-hand=<n> tool-gaps=<#…|none>`. `findings` is the count on the target files before step 1. Every hand fix that a tool should have made is a tool gap with its own lint or codemod issue, linked from #855. `tool-gaps=none` only when there is no such fix.

**Proof of no finding** (owner decision DL-298, #1993). A dogfood child that converts a source file (`packages/*/src` or `tools/scripts`) adds the path of that file to `tools/scripts/changed-lint-listed.json` in the same PR. The list is a JSON array of repository-relative paths, sorted, with no path twice. The `changed-lint` gate lints every listed file on each run, changed or not. It uses the full rule set without the type-assertion ban and `promise-function-async`, until #2201 closes. A listed file with an inline disable directive is a finding. The child adds no `dogfood-*.spec.ts` case. A child that converts only test files lists nothing, because the gate lints a test file when a PR changes it. Before the handoff, `pnpm nx run tools:changed-lint` must print the line `changed-lint: listed <n> files, 0 findings`.

- **Border folder** (owner decision Q117, DL-196). `airlock(...)` and `unwrap(...)` are called only inside `src/airlocks/**` and in the kernel package (Q112, DL-191). A call anywhere else is a finding. Move it into that folder.

## Gates

| Where         | What runs                                                                                                                                                                                                                                                                                                                                                                                        | Who waits                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| Local machine | the local preflight below (affected projects and repository gates), before every push                                                                                                                                                                                                                                                                                                            | the worker                                      |
| Pull request  | the parallel jobs of `.github/workflows/ci.yml` (below): `nx affected` over the same targets, base `origin/main`. `changed-lint`, the full rule set on the files changed against `origin/main`. The `frozen-tests` check against `RED-SHA`, or, without one, that the PR changes no frozen path. `red-scope` checks the RED commit files against RED scope only when the PR body has a `RED-SHA` | the reviewer picks the PR only when CI is green |
| Merge queue   | the targets of the full `STUBS=error pnpm check` on the `merge_group` commit, run as the parallel jobs of `.github/workflows/merge-queue.yml` (below; the workflow sets error mode with #1731). The job `verdict`, with the step `Code verdict on every queued pull request`, fails a PR with no successful `review/verdict` on its head (#1972)                                                 | nobody. The queue merges or ejects              |

Local preflight, in the worktree: the affected projects and the repository gates, as PR CI runs them ([owner decision DL-314](https://github.com/better-effect/effect/issues/2057)). The preflight must finish in under 5 minutes. Never add `--skip-nx-cache` to any command, in a doc or in a run.

All worktrees of one clone share one Nx cache, `<main repo>/.nx/cache`. Nx keys an entry on the input files, so a hit in a second worktree means the same inputs already passed. The `SessionStart` hook in `.claude/settings.json` sets `NX_CACHE_DIRECTORY` for Claude Code. In any other tool (Codex, Gemini, a plain shell), set it by hand before the first `pnpm nx` command:

```sh
export NX_CACHE_DIRECTORY="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.nx/cache"
```

A task that the cache wrongly hides is a bug in that task's inputs. File it as its own issue and do not bypass the cache. The split of the `tools` tests into packages (DL-322, epic #2592 and its per-tool issues) is the planned fix for the slowest tasks.

```sh
pnpm nx run-many -t build -p lint
pnpm nx affected -t lint,typecheck,test,e2e,build,size,dist-scan,api-report --base=origin/main
pnpm nx run-many -t format-check,boundaries,clean-room,changed-lint,pr-size -p tools   # clean-room must print "0 shared lines"
STUBS=error pnpm nx run tools:no-stubs          # GREEN and later (Q97)
node --conditions=@better-effect/source tools/scripts/check-red-scope.ts <RED sha>   # RED and RED review
node --conditions=@better-effect/source tools/scripts/check-tests-frozen.ts <RED sha> --committed   # GREEN and later (no RED files: the base sha of row P10)
```

**PR CI runs as parallel jobs**, each on its own runner, and the repeated setup lives in the local action `.github/actions/setup/action.yml` (Node, pnpm, `pnpm install --frozen-lockfile`, the clean-room clone at the pin, `pnpm nx sync:check`, the lint plugin build, and a restored `.nx/cache`). The jobs are:

| Job id          | What it runs                                                                                                                                                |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `static`        | `pnpm nx affected -t lint,typecheck,build,size,dist-scan,api-report --base=origin/main`                                                                     |
| `unit`          | `pnpm nx affected -t test --exclude=cli,tools --base=origin/main`                                                                                           |
| `cli-test`      | `pnpm nx run cli:test`, only when `pnpm nx show projects --affected` lists `cli`                                                                            |
| `cli-e2e`       | `pnpm nx run cli:e2e`, with the same guard                                                                                                                  |
| `tools-test`    | four shards, each `pnpm nx run-many -t <test-* targets> -p tools`; together `tools:test`, only when `nx show projects --affected` lists `tools`             |
| `gates`         | the repository gates, `no-stubs`, `vocabulary`, `doc-samples` and `red-scope`, every time (`tools` has no Nx dependency on the packages)                    |
| `runtime-smoke` | `pnpm nx run tools:runtime-smoke` on Bun and Deno                                                                                                           |
| `ci`            | the job named `CI`, the check that branch protection requires. It needs every job above, runs `always()`, and fails unless each one finished with `success` |

The local preflight below stays one `nx affected` command over all the targets. A new CI job is a new line in the jobs table and in `needs` of the `ci` job. Never rename the `ci` job: branch protection reads the name `CI`.

PR CI runs further repository gates (`.github/workflows/ci.yml`), and the merge queue runs the full check (`.github/workflows/merge-queue.yml`). A failure outside the affected set comes back there (row I24). The `no-stubs` line is GREEN's error-mode run before its handoff. The merge queue runs `STUBS=error pnpm check` (owner decision Q97, and the workflow sets error mode with #1731).

**The merge queue runs the full check as parallel jobs too**, each on its own runner with the same setup action. Nothing is `affected` there: every job runs on every project. The jobs are `verdict` (`pnpm nx run tools:queue-verdict`), `static` (`pnpm nx run-many -t lint,typecheck,build,size,dist-scan,api-report`), `unit` (`pnpm nx run-many -t test --exclude=cli,tools`), `cli-test` (`pnpm nx run cli:test`), `cli-e2e` (`pnpm nx run cli:e2e`), `tools-test` (`pnpm nx run tools:test`) and `gates` (every repository gate of `pnpm check` on `tools`, with `PR_SIZE_BASE` and `PR_SIZE_QUEUE_REF` from the merge group), and the job named `CI` that needs all of them, runs `always()` and fails unless each one finished with `success`. The union of their targets is the target list of `scripts.check` in `package.json` (`nx sync:check` runs in the setup action); `tools/scripts/test/merge-queue-workflow.spec.ts` fails when the two drift. A new gate in `pnpm check` is a new target in one of these jobs, and a new job is a new id in `needs` of the `ci` job.

The pre-push hook runs lint and typecheck of the affected projects. Tests run in CI. Never push with `--no-verify` or `HUSKY=0` ([owner decision DL-380](https://github.com/better-effect/effect/issues/2382)).

Known load flakes when several preflights run on one machine: `cache:test` "very many waiters…" and `cli:test` "[upgrade] the real pipeline…". Re-run the single test alone before reporting a failure.

**A gate fails only in files that match `origin/main`** ([owner decision DL-445](https://github.com/better-effect/effect/issues/2826)). Do these steps before row I03:

1. Run `git fetch origin` and `git merge origin/main`. Never rebase.
2. Run the full local preflight again.
3. If the failure is gone, continue. Ask no question.
4. If the failure stays, find the open `priority:hotfix` issue for it. If there is none, file one ([DL-405](https://github.com/better-effect/effect/issues/2606)). Add `Depends on #<hotfix>` to your issue. Release the claim and take other work.

A `QUESTION` about a gate failure carries the line `merged origin/main <sha>, failure persists` (section "Owner questions").

**A new `jscpd` clone** ([owner decision DL-437](https://github.com/better-effect/effect/issues/2810)). Do not only move the copied code into a helper. First post a short research note on your issue. The note says why the code was copied. It also names the lint rule, with a fix message, that would have prevented the copy. File that lint issue under #1299 (DL-409). The dedup may land in the same PR.

## Worktree and pull request flow

1. `git fetch origin && git worktree add ../effect-wt/issue-<n> issue-<n>` (RED creates the branch through the claim first, and later stages check it out).
2. In the worktree: fetch the clean-room reference once (command below; without it the clean-room check has nothing to compare with), then `pnpm install --frozen-lockfile --prefer-offline`, then `pnpm nx run-many -t build -p lint` (lint hosts load the built plugin).
3. Commit with explicit paths. RED: one `test(...)` commit. GREEN: one or more `feat(...)` / `fix(...)` commits. No amend, no force push.
4. Preflight, then `git push origin issue-<n>`.
5. RED opens the PR as a draft (row P01). GREEN marks it ready (P03). A plan with no RED files: GREEN opens it ready (P10).
6. After `VERDICT: APPROVED`: rows I21 or I22, then P05 or P07. The merge queue merges, or ejects (P06).
7. The worker removes its worktree after the merge (`git worktree remove`).

Gate inputs under `ai-plans/`:

- `ai-plans/rows` (behaviour ledger rows, read by `tools/scripts/behaviour-coverage.ts`) is **tracked in git**. The rows map ids to tests. RED writes no feature file (DL-216). The old ones under `ai-plans/bdd` stay frozen until the DL-216 cleanup (#1089) deletes them.
- `ai-plans/upstream/effect-src` (the clean-room reference, read by `tools/scripts/clean-room-check.ts`) is upstream code and is **never committed**. Every machine and CI fetch it at the pinned commit:

  ```sh
  git clone --filter=blob:none https://github.com/Effect-TS/effect.git ai-plans/upstream/effect-src && git -C ai-plans/upstream/effect-src checkout 713030eef4e7151d84fde7cdd122917988b2bae9
  ```

- Everything else in `ai-plans/` stays git-ignored. `ai-plans/.frozen` (old hash manifests) is no longer needed. The old task files, plans and handoffs are archived on Drive (`ai-plans-2026-12-01-final.tgz`, job-state folder). Each issue names the task ids it replaces.

## Set-up

One-time set-up (connecting T3 Code over MCP, per-machine tools; the merge queue, S-3, is done, DL-255) and the items still to do (CI, branch protection, the GREEN hook, fragments, releases) are in `docs/agent-guide/prerequisites.md`. This document assumes the labels exist. Each S-item there names the fallback that applies until it lands.

## Open items (owner decides)

| #   | Question                                                                                                                                     | Default used until decided                      |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| O-1 | The clean-room check passes silently when `ai-plans/upstream/effect-src` is missing. Should it fail instead, so CI cannot skip it?           | CI fetches the reference before the check (S-2) |
| O-2 | RED-BDD and RED-SPEC were written by two separate agents. Is one RED run for both enough now that RED review exists?                         | one RED step does both (DL-216)                 |
| O-3 | Does a Drive sync PR (it touches only `docs/architecture/**`) wait for the owner, as G0's "docs export pin" rule says?                       | no: code review merges it like any PR (DL-211)  |
| O-5 | T3 Code delegation is young. If it breaks, do plain Claude Code and Codex sessions started by hand with the same one-line briefs replace it? | yes                                             |

## Why it is built this way

Short record of the research of 1 Dec 2026 (full report in the owner's Claude project). Read it before changing a rule.

- **A comment or an assignee is not a lock.** Several 2026 agent repositories report duplicate pull requests from claim-comment schemes, also on a shared account. A ref that only one creator can make is the fix. Leases cover crashed workers.
- **Prompt rules do not stop test tampering.** The ImpossibleBench study (arXiv 2510.20270) found that Claude models cheat mainly by editing test files, that strict prompts barely help on real repository tasks, and that read-only tests work well. Hence the mechanical freeze and the `DISPUTE` exit (row I15).
- **Models favour their own output** when they judge it (arXiv 2404.13076), and structured rubrics reduce that. Hence cross-vendor review against named G8 rows.
- **Instruction files are advice, not enforcement.** Every "never" that matters gets a CI check or a hook (S-2 to S-5).
- **A merge queue only works when CI listens to `merge_group`**, and a required check that never reports blocks the queue (S-3).
- **Cost grows fast with the number of agents.** Anthropic measured about 15 times the tokens of a chat for multi-agent runs. Hence two RED, two GREEN, five code reviewers and five plan reviewers on `gpt-6-luna` (DL-255, #2113), one of everything else, and scaling by stage counts.
- **Durable state lives outside the models.** The systems that last keep the queue in a tracker and separate operational roles. Hence GitHub issues as the only queue and roles instead of personas.
