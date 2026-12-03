# Process — how better-effect is built

Source of truth for _what_ to build: the GitHub issues and epics of this repository (one issue = one concern = one pull request; an epic groups them as its GitHub sub-issues, or as its checklist) and `docs/architecture/` (a read-only mirror of the Google Drive documents; Drive is the master of specs and decisions). Source of truth for _how_: this file, `AGENTS.md` (the rules every agent loads) and the runbooks in `docs/agent-guide/runbooks/`. API tracking per package: `docs/api-map/`.

This version replaces the single-orchestrator process of 30 Nov 2026. It records the owner's decisions of 1 Dec 2026, the findings of the research pass of the same day (section "Why it is built this way"), and the one-meaning labels and transition tables of owner decision Q110 (DL-189, #813): this file holds the tables, the runbooks name their rows, and `AGENTS.md` holds the hard rules.

## Goal

1. Nx + pnpm monorepo `@better-effect/{core,schedule,cache,wire,test}` — enough to replace every Effect use in zephyr-iac-ephemeral PR #55 (`lambda/stripe-webhook-router`).
2. `eslint-plugin-yagni-effect` — migration **lint + autofix** (Effect → better-effect) and an enforcer rule set; runs in ESLint 10, oxlint (jsPlugins) and rslint; `yagni-effect migrate` CLI runs the lint → fix → typecheck loop to a fixpoint.
3. `docs/migration/effect-to-better-effect.md` — covers only what the fixers can't, every rule message links into it.
4. Router migrated on branch `refactor/stripe-router-better-effect` (off PR #55 head `5e583e2`), better-effect from offline tarballs, rslib bundle kept.

## The team: activities, not fixed agents

Work is split into activities. A session takes an activity when its brief, or the supervisor's wake message, names that activity's runbook. Sessions run on several machines (T3 Code threads, Claude Code in VS Code, the owner's and teammates' computers) and coordinate only through GitHub. Nobody hands an issue to a worker: each worker picks and claims its own (section "Pickable").

| Activity    | Runbook          | Runs as                                                                       | Trigger                                       | Rows it acts on                                     |
| ----------- | ---------------- | ----------------------------------------------------------------------------- | --------------------------------------------- | --------------------------------------------------- |
| Supervisor  | `supervisor.md`  | T3 scheduled task, one pass every 5 minutes, fresh session; `claude-opus-5-5` | the timer                                     | I01, I02, I23, I26, I27, I30–I34, P08, P11, W04–W08 |
| Sync        | `sync.md`        | 1 × `claude-sonnet-5-5`                                                       | a Drive change, or the owner asks             | I28, I29                                            |
| Planning    | `planning.md`    | 1 × `claude-opus-5-5`, plus FLEX                                              | pickable `stage:plan`                         | I03, I06, I07                                       |
| Plan review | `plan-review.md` | 1 × `gpt-6.2-sol`                                                             | pickable `stage:plan-review`                  | I03, I08–I12                                        |
| RED         | `red.md`         | 2 × `claude-sonnet-5-5`                                                       | pickable `stage:red`                          | I03, I13, I16, I17, P01                             |
| RED review  | `red-review.md`  | 1 × `gpt-6.2-sol`                                                             | pickable `stage:red-review`                   | I03, I10–I12, I14, P02                              |
| GREEN       | `green.md`       | 2 × `claude-sonnet-5-5`                                                       | pickable `stage:green`                        | I03, I15, I18, P03, P10                             |
| Code review | `code-review.md` | 4 × `gpt-6.2-sol` (owner, 3 Dec 12:11)                                        | pickable `stage:code-review` or `stage:merge` | I03, I10–I12, I19–I22, I24, I35, P04–P06, P09       |
| Owner desk  | `owner-desk.md`  | a session the owner's decision partner starts                                 | the owner relays a choice                     | I04, I05                                            |
| Owner       | (a person)       | —                                                                             | the `wait:owner` list (view: #730)            | answers, P07                                        |

- The reviewer of an artifact is always a model from a different vendor than its author. The supervisor may change any model in the table, but never breaks this rule.
- Codex (`gpt-6.2-sol`, OpenAI) is the permanent reviewer; the team uses no Gemini (owner decision Q3, 2 Dec 2026).
- **FLEX** (owner, 3 Dec 2026). The supervisor may wake an idle Claude author (RED or GREEN) whose own stage has nothing pickable as an extra planner. It runs `planning.md` until its own stage has pickable work, and checks its own stage first on every pass. An idle Codex reviewer may take any review stage. Reviews always stay with the other vendor.
- **Worker ids** are `<login>/<machine>/<activity>-<slot>`. Each running session has its own. A subagent has no worker id: it never claims and never posts a `CLAIM`, and it works under its parent's claim. A duplicate is row W08.
- Every runbook has the same five parts: Trigger, Pick and claim, Steps, Done, Handoff. A brief is one line: the worker id, the model, the activity, and "read `AGENTS.md` and `docs/agent-guide/runbooks/<activity>.md`".
- Start small: 2 RED, 2 GREEN, 4 code review (owner, 3 Dec 2026 12:11, Q110), 1 of each other activity. Multi-agent runs cost many times the tokens of one session.

## Labels and state (owner decision Q110, DL-189)

An issue's state has three axes, with at most one value on each.

| Axis  | Values                                                                                        | Meaning                                                                                                                                                                                                                                                                                  |
| ----- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| stage | none (backlog), `stage:plan`, … `stage:merge`                                                 | where the work is; the stage's activity acts next                                                                                                                                                                                                                                        |
| wait  | none, `wait:owner`                                                                            | the owner acts next, and only for one of two reasons (owner, 3 Dec 2026 12:31): (a) a PR is fully ready for his merge (row I22), or (b) work is blocked by his ruling (rows I03, I11, I12, I27, I32). The newest `QUESTION`, `NEEDS-HUMAN` or `READY FOR OWNER MERGE` comment says which |
| kind  | none (work), `epic`, `kind:decision`, `kind:tracking`; and `repo:website` / `repo:benchmarks` | the sort of item; only a switch in the tables                                                                                                                                                                                                                                            |

| Label                             | Meaning                                                                                                            | Set by (row)                                                 | Removed by (row)                                                               |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| `stage:plan`                      | plan missing or sent back                                                                                          | I01, I04, I10, I11, I28, I30                                 | I04, I06                                                                       |
| `stage:plan-review`               | plan waits for its review                                                                                          | I04, I06                                                     | I04, I08–I11, I28                                                              |
| `stage:red`                       | failing tests missing, sent back, or disputed                                                                      | I04, I08, I10, I11, I15                                      | I04, I13, I16, I17, I28                                                        |
| `stage:red-review`                | RED commit waits for its review                                                                                    | I04, I13, I16                                                | I04, I10, I11, I14, I28                                                        |
| `stage:green`                     | implementation missing or sent back                                                                                | I04, I09, I10, I11, I14, I17, I19, I20, I24, I34, I35        | I04, I15, I18, I28                                                             |
| `stage:code-review`               | ready PR waits for its review                                                                                      | I04, I18, I23, I33                                           | I04, I10, I11, I19–I22, I35, I28                                               |
| `stage:merge`                     | approved at the current head; waits for its merge                                                                  | I21, I22                                                     | I04, I23–I25, I33, I34                                                         |
| `wait:owner`                      | the owner acts next: a fully ready PR to merge, or a ruling (owner, 3 Dec 2026 12:31); nobody else picks the issue | I03, I11 and I12 (on the decision issue), I12, I22, I27, I32 | I04, I05; I23, I33, I34 only when the newest marker is `READY FOR OWNER MERGE` |
| `kind:decision`                   | an owner decision; closed by an `ANSWER`, never by a PR                                                            | I04, I11, I12                                                | never (I05 closes the issue)                                                   |
| `kind:tracking`                   | a team page (#730 owner queue, #731 supervisor log); never taken in                                                | the supervisor                                               | never                                                                          |
| `epic`                            | groups one-concern issues; never taken in                                                                          | the owner                                                    | never (I31 closes the issue)                                                   |
| `repo:website`, `repo:benchmarks` | the code PR lives in that repository (section "Cross-repo work")                                                   | the owner or the planner                                     | never                                                                          |
| `risk-path`                       | property: the planned or changed files touch a risk path (`AGENTS.md` section 8); the owner merges                 | the planner (issue), the PR author (PR)                      | never                                                                          |

`scope:*` is grouping only. Epic membership is the epic's GitHub sub-issues (or its checklist), and order is `Depends on` plus age; the `epic:E*` and `wave:*` labels are gone (owner, 3 Dec 2026 14:28). The kind label `epic` stays, because intake must skip epics. PRs carry no state label, only `risk-path`.

Facts without a label, and their single source:

| Fact                              | Single source                                                                     |
| --------------------------------- | --------------------------------------------------------------------------------- |
| the issue depends on another      | the `Depends on` line of the issue body                                           |
| who holds the issue               | the claim ref (lock); the newest `CLAIM` comment (lease)                          |
| author model, for the vendor rule | `model=` in `PLAN READY`, `RED READY`, `GREEN READY`                              |
| verdict, round and findings       | the `VERDICT` comment with its `ROUND:` line                                      |
| the tests are frozen              | the `RED-SHA:` line in the PR body                                                |
| the code is approved at a head    | the `review/verdict` commit status on that sha                                    |
| why the owner must act            | the newest `QUESTION`, `NEEDS-HUMAN` or `READY FOR OWNER MERGE sha=<sha>` comment |
| GREEN disputes a RED test         | the newest `DISPUTE` comment                                                      |
| a merge into `main` is running    | the ref `claim/merge-0`                                                           |
| the owner accepts a failed check  | an `OWNER ACCEPTS <check> sha=<head>` comment                                     |

## Pickable

An issue is pickable for an activity when all of these hold:

1. it is open and has that activity's `stage:*` label (code review: `stage:code-review` or `stage:merge`);
2. it has no `wait:owner`;
3. nobody holds a live claim for that stage (section "Claiming" says when a claim is live);
4. every issue on its `Depends on` line is closed. One exception: the author stages (plan, red, green) ignore an open `kind:decision` issue that row I11 or I12 added, so `[fix]` work goes on; review stages never ignore it;
5. code review only: the PR is ready and its checks have finished (section "Checks and merge-ready"). A missing or pending expected check means not pickable yet.

Order: your own issues sent back to you, then issues that have an open PR, then the oldest.

```sh
gh issue list -R $R --state open --limit 500 --label "<stage label>" --search "-label:wait:owner sort:created-asc" --json number,title,body
```

## Checks and merge-ready

- **Expected checks** on a PR head: `CI` (the pull-request workflow) and `frozen-tests` (#795). The code reviewer also runs `check-tests-frozen.ts <frozen base> --committed` itself; the frozen base is the `RED-SHA`, or `$(git merge-base origin/main HEAD)` for a PR without one (row P10). A target repository without its own CI (section "Cross-repo work", bootstrap) has no expected checks: there check 1 below means the target gate and the frozen-path diff, both run by the code reviewer on the head and named in the verdict, passed, and no check reported on the head failed.
- **Checks finished**: every expected check has reported on the head and none is pending. **A check failed**: any check on the head, required or not, failed, except `review/verdict`, which the review itself writes.
- **Merge-ready** ("fully ready", owner, 3 Dec 2026 12:31; the one guard of rows I22, I34, I35, P05, P06, P07), all on the current head:
  1. every expected check passed and no check failed ("A check failed" above, the same rule as row I19); for an owner merge only, a failed check also counts as passed when the owner commented `OWNER ACCEPTS <check> sha=<head>` for that check on that head;
  2. a `VERDICT: APPROVED` for this head and `review/verdict` success on it;
  3. the PR is ready and not `DIRTY`;
  4. zero unresolved review threads, from anyone, bots included: count every page: `gh api graphql --paginate -f query='query($endCursor:String){repository(owner:"better-effect",name:"<repo>"){pullRequest(number:<pr>){reviewThreads(first:100,after:$endCursor){nodes{id isResolved} pageInfo{hasNextPage endCursor}}}}}' --jq '.data.repository.pullRequest.reviewThreads.nodes[]|select(.isResolved==false)|.id'`. The check passes only when this command exits `0` and prints nothing; a non-zero exit (a failed page, a GraphQL error) fails it, never counts as zero;
  5. no unanswered PR comment or review body: each one that asks a question or requests a change has a later reply that answers it.
- **`READY FOR OWNER MERGE sha=<head>`** lists the result of each of the five checks above (check names and states, verdict and round, mergeable state, unresolved-thread count, unanswered-comment count), and until the merge queue exists the line `merge lock: claim/merge-0`.

## Issue table

One row per (state, event); where two rows could match, the row says which wins. "→" is the next state.

| Id  | State                                                                            | Event                                                                                                                                                                                                                                                    | Action                                                                                                                                                                                                                                                               | →                                                                   | Actor         |
| --- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------- |
| I01 | backlog, work                                                                    | intake pass; pickable `stage:plan` below the cap; no open dependency; not release or publish work                                                                                                                                                        | add `stage:plan`. Cap: keep at least 2 × active planners and at most 20 pickable `stage:plan` issues; at most 5 per pass; oldest first                                                                                                                               | plan                                                                | supervisor    |
| I02 | backlog, `epic` / `kind:decision` / `kind:tracking`                              | intake pass                                                                                                                                                                                                                                              | nothing                                                                                                                                                                                                                                                              | same                                                                | supervisor    |
| I03 | any                                                                              | a worker needs an owner decision, or the spec is unclear or wrong                                                                                                                                                                                        | `QUESTION` comment (section "Owner questions"), add `wait:owner`, push work in progress, release the claim, take another issue                                                                                                                                       | same + `wait:owner`                                                 | the worker    |
| I04 | any + `wait:owner`, work; newest marker `QUESTION` or `NEEDS-HUMAN`              | the owner's choice is relayed                                                                                                                                                                                                                            | `ANSWER` comment; link the decision's `kind:decision` issue, filing it (closed) only if none exists yet; remove `wait:owner`; move the stage as the answer says. An issue in `stage:merge` always goes to `stage:code-review`, where code review re-checks readiness | the stage the answer names; from merge: code-review; otherwise same | owner desk    |
| I05 | `kind:decision` + `wait:owner`                                                   | the owner's choice is relayed                                                                                                                                                                                                                            | `ANSWER` comment; remove `wait:owner`; close the issue; comment the `ANSWER` link on each issue whose `Depends on` names it                                                                                                                                          | closed                                                              | owner desk    |
| I06 | plan                                                                             | plan complete                                                                                                                                                                                                                                            | `PLAN READY round=<r> planner=<id> model=<model>`                                                                                                                                                                                                                    | plan-review                                                         | planner       |
| I07 | plan                                                                             | estimate above 2000 changed lines, or more than one concern                                                                                                                                                                                              | keep the first slice in this issue; file the rest as backlog issues with `Depends on`; re-plan                                                                                                                                                                       | plan                                                                | planner       |
| I08 | plan-review                                                                      | `APPROVED`, the plan lists RED files                                                                                                                                                                                                                     | verdict comment                                                                                                                                                                                                                                                      | red                                                                 | plan reviewer |
| I09 | plan-review                                                                      | `APPROVED`, the plan lists no RED files (no testable behaviour, Q110 D7)                                                                                                                                                                                 | verdict comment                                                                                                                                                                                                                                                      | green                                                               | plan reviewer |
| I10 | any review stage                                                                 | `CHANGES_REQUESTED`, rounds 1 to 4, no `[decision]` finding                                                                                                                                                                                              | verdict comment                                                                                                                                                                                                                                                      | the author stage (plan, red or green)                               | reviewer      |
| I11 | any review stage                                                                 | `CHANGES_REQUESTED`, rounds 3 or 4, at least one `[decision]` finding                                                                                                                                                                                    | for each `[decision]` finding: a `kind:decision` issue with `wait:owner` and the `QUESTION`, added to this issue's `Depends on` line; verdict comment. The author fixes the `[fix]` findings meanwhile                                                               | the author stage                                                    | reviewer      |
| I12 | any review stage                                                                 | `CHANGES_REQUESTED`, round 5                                                                                                                                                                                                                             | `[decision]` findings as in I11; `NEEDS-HUMAN` comment: what keeps failing, the findings per round, one way out                                                                                                                                                      | same + `wait:owner`                                                 | reviewer      |
| I13 | red, newest marker not `DISPUTE`                                                 | RED commit pushed, spec fails for the right reason                                                                                                                                                                                                       | `RED READY round=<r> worker=<id> model=<model> sha=<sha>`                                                                                                                                                                                                            | red-review                                                          | RED           |
| I14 | red-review                                                                       | `APPROVED`                                                                                                                                                                                                                                               | verdict; P02                                                                                                                                                                                                                                                         | green                                                               | RED reviewer  |
| I15 | green                                                                            | GREEN believes a frozen test is wrong                                                                                                                                                                                                                    | `DISPUTE` comment: the test, why it contradicts the criterion or spec, a 5W1H of the test change; push work in progress; release                                                                                                                                     | red                                                                 | GREEN         |
| I16 | red, newest marker `DISPUTE`                                                     | RED agrees and pushes a new RED commit                                                                                                                                                                                                                   | `DISPUTE ACCEPTED`; `RED READY`                                                                                                                                                                                                                                      | red-review                                                          | RED           |
| I17 | red, newest marker `DISPUTE`                                                     | RED disagrees                                                                                                                                                                                                                                            | `DISPUTE REJECTED` with the criterion that requires the test                                                                                                                                                                                                         | green                                                               | RED           |
| I18 | green                                                                            | the planned change is done (pushed, or an adopted PR that already does what the plan says, with no new commit), spec passes, preflight green                                                                                                             | P03 or P10; `GREEN READY round=<r> worker=<id> model=<model> sha=<sha>`                                                                                                                                                                                              | code-review                                                         | GREEN         |
| I19 | code-review                                                                      | a check failed (section "Checks and merge-ready"), and the PR is not `DIRTY`                                                                                                                                                                             | comment `CI RED <check>`                                                                                                                                                                                                                                             | green                                                               | code reviewer |
| I20 | code-review                                                                      | the PR conflicts with `main` (`DIRTY`; wins over I19)                                                                                                                                                                                                    | comment `MERGE CONFLICT`                                                                                                                                                                                                                                             | green                                                               | code reviewer |
| I21 | code-review                                                                      | `APPROVED`, and agents may merge it: no `risk-path` (cross-repo: as section "Cross-repo work" says)                                                                                                                                                      | verdict; P04                                                                                                                                                                                                                                                         | merge                                                               | code reviewer |
| I22 | code-review                                                                      | `APPROVED`, only the owner may merge it (`risk-path`; cross-repo: as section "Cross-repo work" says), and it is merge-ready                                                                                                                              | verdict; P04; `READY FOR OWNER MERGE sha=<head>` with the check results (section "Checks and merge-ready")                                                                                                                                                           | merge + `wait:owner`                                                | code reviewer |
| I23 | merge (with or without `wait:owner`)                                             | the PR head is not the approved sha (wins over I33 and I34)                                                                                                                                                                                              | comment `MERGE WITHDRAWN: new commit <sha> after approval`; remove `wait:owner` only if the newest marker is `READY FOR OWNER MERGE`                                                                                                                                 | code-review                                                         | supervisor    |
| I24 | merge                                                                            | the merge check failed, `gh` reports a conflict, or the queue ejected the PR                                                                                                                                                                             | comment `MERGE CHECK FAILED <target>`, `MERGE CONFLICT` or `QUEUE EJECTED <job>`                                                                                                                                                                                     | green                                                               | code reviewer |
| I25 | merge                                                                            | the PR is merged                                                                                                                                                                                                                                         | GitHub closes the issue (`Closes #<n>`)                                                                                                                                                                                                                              | closed                                                              | GitHub        |
| I26 | any stage                                                                        | a claim ends without its worker: its `lease-until` is past, or a first RED branch has had `UNCLAIMED BRANCH` on the issue for 60 minutes with no `CLAIM`; no `RELEASED` names that claim yet; no earlier `reason=lease-expired` for this issue and stage | a claim ref: delete it. A first RED branch: keep it. Post `RELEASED stage=<stage> worker=<id> lease-until=<the CLAIM's lease-until, or none> reason=lease-expired`, plus `head=<sha of issue-<n>>` for a first RED branch                                            | same                                                                | supervisor    |
| I27 | any stage                                                                        | as I26, but an earlier `reason=lease-expired` for this issue and stage names a different claim                                                                                                                                                           | as I26, plus a `NEEDS-HUMAN` comment                                                                                                                                                                                                                                 | same + `wait:owner`                                                 | supervisor    |
| I28 | plan-review, red, red-review, green or code-review                               | a synced doc contradicts the plan                                                                                                                                                                                                                        | `SYNC <handoff>: <doc> § <heading> changed — <why>`                                                                                                                                                                                                                  | plan                                                                | sync          |
| I29 | none                                                                             | a synced doc describes work that no issue covers                                                                                                                                                                                                         | create the issue from `.github/ISSUE_TEMPLATE/1-issue.md` with its source and labels, no stage                                                                                                                                                                       | backlog                                                             | sync          |
| I30 | any                                                                              | an open PR closes no issue, or its issue has no stage                                                                                                                                                                                                    | create or attach the issue; `Closes #<n>` in the PR body; comment `ADOPTED PR #<pr>`. The planner plans the PR's files; after plan review the author adopts the PR (P01 or P10)                                                                                      | plan                                                                | supervisor    |
| I31 | `epic`                                                                           | every sub-issue (or checklist item) is closed                                                                                                                                                                                                            | close the epic                                                                                                                                                                                                                                                       | closed                                                              | supervisor    |
| I32 | any review stage, no `wait:owner`                                                | the newest verdict is a round-5 `CHANGES_REQUESTED` with no `NEEDS-HUMAN` or `ANSWER` after it                                                                                                                                                           | `NEEDS-HUMAN` comment that names the missed escalation                                                                                                                                                                                                               | same + `wait:owner`                                                 | supervisor    |
| I33 | merge + `wait:owner`, newest marker `READY FOR OWNER MERGE`, head still approved | the PR is one agents may merge (I21's condition)                                                                                                                                                                                                         | remove `wait:owner`; comment `MERGE WITHDRAWN: agents may merge it (AGENTS.md section 5)`                                                                                                                                                                            | code-review                                                         | supervisor    |
| I34 | merge, head still approved                                                       | it is no longer merge-ready: a check failed without an owner acceptance, the PR is `DIRTY`, a review thread is unresolved, or a PR comment is unanswered                                                                                                 | comment `MERGE WITHDRAWN: <the failed checks of merge-ready>`; remove `wait:owner` only if the newest marker is `READY FOR OWNER MERGE`                                                                                                                              | green                                                               | supervisor    |
| I35 | code-review                                                                      | `APPROVED`, but not merge-ready only because a review thread is unresolved or a PR comment is unanswered                                                                                                                                                 | comment `NOT READY: <threads and comments>`; P04 sets `review/verdict` to `pending` on the head, replacing an earlier `success`; not a new verdict round; never `wait:owner`                                                                                         | green                                                               | code reviewer |

Kind switch `repo:website` / `repo:benchmarks`: the same rows. The PR, the `RED-SHA:` line, the RED and code verdicts and `review/verdict` live in the target repository; I21 and I22 follow section "Cross-repo work".

```mermaid
stateDiagram-v2
    direction LR
    [*] --> plan: I01 intake, I30 orphan PR
    plan --> plan_review: I06
    plan_review --> red: I08
    plan_review --> green: I09 no RED files
    plan_review --> plan: I10, I11
    red --> red_review: I13, I16
    red_review --> green: I14
    red_review --> red: I10, I11
    green --> red: I15 DISPUTE
    red --> green: I17
    green --> code_review: I18
    code_review --> green: I10, I11, I19, I20, I35
    code_review --> merge: I21, I22
    merge --> code_review: I04, I23, I33
    merge --> green: I24, I34
    merge --> [*]: I25
    note right of code_review
        wait:owner can sit on any stage (I03, I12, I22, I27, I32)
        and stops every pick until it is removed (I04, I05; I23, I33, I34 for a merge hand-off).
    end note
```

## PR table

A PR's state is GitHub's own facts: draft or ready, CI, mergeable, `review/verdict` on the head sha, and the `RED-SHA:` line.

| Id  | PR state                                                                                                                                                        | Event                                                                                                                  | Action                                                                                                                                                                                                                                                                                                                                                                                                                      | →                 | Actor         |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | ------------- |
| P01 | none, or an adopted PR (I30)                                                                                                                                    | first RED commit pushed                                                                                                | a change to a process doc while another open PR changes one: open no PR, apply P11's `Depends on` and hand off. Else, no PR: open a draft PR (title = issue title, body starts `Closes #<n>`, failing test names, gate results). Adopted PR: push the RED commit to its branch, convert it to draft, add the same body lines                                                                                                | draft             | RED           |
| P02 | draft or ready                                                                                                                                                  | RED approved (I14)                                                                                                     | write `RED-SHA: <sha>` in the body, replacing an older line; the frozen paths are locked to it                                                                                                                                                                                                                                                                                                                              | same, frozen      | RED reviewer  |
| P03 | draft or ready                                                                                                                                                  | GREEN done (I18)                                                                                                       | mark a draft ready; refresh the preflight results in the body                                                                                                                                                                                                                                                                                                                                                               | ready             | GREEN         |
| P04 | ready                                                                                                                                                           | code verdict posted                                                                                                    | `review/verdict` on the head sha, replacing any earlier state: `success` for `APPROVED` when no I35 condition holds; `pending` for `APPROVED` under I35 (description `NOT READY`); `failure` for `CHANGES_REQUESTED`. Only `success` counts for merge-ready check 2                                                                                                                                                         | same, with status | code reviewer |
| P05 | merge-ready without any owner-accepted failure; issue in `stage:merge`, no `wait:owner`, no `risk-path`                                                         | the merge queue exists                                                                                                 | `gh pr merge <pr> --squash --auto`                                                                                                                                                                                                                                                                                                                                                                                          | queued            | code reviewer |
| P06 | as P05                                                                                                                                                          | no merge queue yet (S-3)                                                                                               | the merge-lock fallback in `code-review.md`, "Handoff"                                                                                                                                                                                                                                                                                                                                                                      | merged, or I24    | code reviewer |
| P07 | merge-ready; issue in `stage:merge` + `wait:owner`, newest marker `READY FOR OWNER MERGE sha=<head>`                                                            | the owner merges                                                                                                       | take `claim/merge-0` first, re-check all five merge-ready checks under the lock (any failure is I34), merge, delete the lock                                                                                                                                                                                                                                                                                                | merged            | owner         |
| P08 | open                                                                                                                                                            | supervisor pass                                                                                                        | name the mover: the activity of its issue's stage (code review also for a red or `DIRTY` PR still in `stage:code-review`, I19/I20), or the owner when `wait:owner`; wake that worker if idle; owner items in #730                                                                                                                                                                                                           | same              | supervisor    |
| P09 | open, more than 2000 changed lines (generated code excluded)                                                                                                    | review                                                                                                                 | a mechanical finding                                                                                                                                                                                                                                                                                                                                                                                                        | same              | the reviewer  |
| P10 | none, or an adopted PR without `RED-SHA` (I30); the plan lists no RED files (I09)                                                                               | first GREEN commit pushed, or the preflight passed on an adopted head that already does what the plan says (no commit) | a change to a process doc while another open PR changes one: open no PR, apply P11's `Depends on` and hand off. Else, no PR: open it ready with the title, `Closes #<n>` and the gate results, and no `RED-SHA` line. Adopted PR: add the gate results to its body, mark it ready. The `frozen-tests` gate refuses a `RED-SHA` that is already on `main`, and without one it passes only when the PR changes no frozen path | ready             | GREEN         |
| P11 | open, changes a process doc (`AGENTS.md`, `CLAUDE.md`, `docs/process.md`, `docs/agent-guide/**`, `.claude/**`, `.gemini/**`), and an older open PR already does | supervisor pass                                                                                                        | close the newer PR with the comment `ONE PROCESS PR: closed until #<older PR> merges; fold the change into it, or reopen this PR after it merges` (owner, 3 Dec 2026 12:32). Keep its branch; add `Depends on #<older PR's issue>` to its issue, so it is not pickable (Pickable rule 4) and the supervisor names no mover for it. After that merge, its author reopens the PR on the next pass                             | closed            | supervisor    |

## Worker table

Owner decision Q47 (2 Dec 2026). "Restart with fresh context" means a new turn that gets only the worker's brief. On each pass the supervisor applies W08 first, then W04–W07 to the sessions that remain.

| Id  | State                                                                                                               | Event                                        | Action                                                                                                                                                                                                                                                                          | →                  | Actor      |
| --- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ---------- |
| W01 | worker                                                                                                              | a pass starts                                | `git fetch origin`; pick (section "Pickable"); claim; work                                                                                                                                                                                                                      | working            | worker     |
| W02 | worker                                                                                                              | the pass found no work                       | hold no claim; `sleep 180`; next pass                                                                                                                                                                                                                                           | waiting            | worker     |
| W03 | worker                                                                                                              | 30 minutes in a row without work             | end the turn with `IDLE <activity> <worker id> since <UTC time>`                                                                                                                                                                                                                | idle               | worker     |
| W04 | thread waiting on a tool, an approval or a question (any duration), or running with activity in the last 15 minutes | supervisor pass                              | none; a wait longer than 15 minutes goes into the log                                                                                                                                                                                                                           | same               | supervisor |
| W05 | thread running, not waiting (W04), and no activity for 15 minutes or more                                           | supervisor pass                              | interrupt it; restart it with fresh context; free its expired claims (I26, I27)                                                                                                                                                                                                 | running            | supervisor |
| W06 | thread completed with an `IDLE` line                                                                                | its stage has pickable work, or FLEX applies | wake it with fresh context (FLEX: with "run `planning.md` until your own stage has pickable work")                                                                                                                                                                              | running            | supervisor |
| W07 | thread failed, interrupted, or completed without an `IDLE` line; not retired by W08                                 | supervisor pass                              | free its claims (`RELEASED … reason=worker-dead`); restart it with fresh context                                                                                                                                                                                                | running            | supervisor |
| W08 | two live sessions with one worker id (two threads, or live `CLAIM` comments with that id from two worktrees)        | supervisor pass                              | keep the session the supervisor started, otherwise the older one; tell the other to finish its pass, release its claims and stop; log `DUPLICATE ID <id> retired <thread>`. A retired session is never restarted; a replacement, if staffing needs one, gets the next free slot | one session per id | supervisor |

## Claiming

All agents may share one GitHub account, so an assignee or a comment cannot be a lock. The lock is a Git ref created through the GitHub API, which refuses to create a ref that exists. Commands are in `AGENTS.md`, section 4.

- Claim ref: `claim/<stage>-<n>`. First RED run: creating the work branch `issue-<n>` is the claim, and the same branch carries the work to the merge.
- A plan with no RED files: GREEN claims `claim/green-<n>` and creates `issue-<n>` from `origin/main` if it does not exist; a retake reuses the branch. The PR carries no `RED-SHA` (row P10); its frozen base is `$(git merge-base origin/main HEAD)`, so the PR's own changes must hold no frozen path.
- A second RED run on the same issue (a retake, a `DISPUTE`, a sent-back review) claims with `claim/red-<n>`, because `issue-<n>` exists already.
- An adopted PR (I30) keeps its head branch: wherever a runbook says `issue-<n>`, use that branch. Its RED run claims `claim/red-<n>` (there is no first-RED branch claim), checks out that branch and follows P01. GREEN on an adopted PR follows P10 while it has no `RED-SHA`, otherwise P03. When the adopted PR already does what the plan says, GREEN adds no commit: it runs the preflight and hands off.
- The claim comment is for people and for the lease: `CLAIM stage=<stage> worker=<login>/<machine>/<slot> model=<model id> lease-until=<UTC ISO time>`.
- Lease: 60 minutes, extended by editing the comment at least every 30 minutes.
- Release: the worker deletes its claim ref at handoff, when blocked, and when it stops, and posts `RELEASED stage=<stage> worker=<id> lease-until=<its CLAIM's lease-until> reason=<handoff|blocked|stopped>`. A first RED claim has no ref to delete; `RED READY` or that `RELEASED` ends it. GitHub deletes the work branch after the merge.
- A claim is live while its ref exists. A first RED claim is live from the moment `issue-<n>` exists until `RED READY`, a `RELEASED` that names it, or the supervisor's I26; an expired lease alone does not end it. A RED retake (`claim/red-<n>`) waits until the first RED claim is no longer live. A first RED branch with no `CLAIM` comment gets `UNCLAIMED BRANCH issue-<n> <UTC>` from the supervisor; row I26 ends it 60 minutes later. Once I26 has ended a first RED claim, a `CLAIM stage=red` the creator posts later does not make it live again: before every push the first RED worker re-reads the issue, and if `UNCLAIMED BRANCH` or a `RELEASED … reason=lease-expired` for stage red is newer than its branch creation, it stops and pushes nothing.
- **Write fence for `issue-<n>`.** Pushes are never forced, so GitHub accepts a push only on top of the branch head the worker built on. I26 on a first RED claim writes that head into its comment (`head=<sha>`), and a RED retake starts from it. Any RED worker whose push is rejected as not a fast-forward, or a retake that finds `origin/issue-<n>` past the recorded `head=<sha>` with a commit it did not make, stops, pushes nothing and asks (row I03). So of two racing workers at most one adds commits, and the other is stopped by GitHub itself.
- Expired leases: rows I26 and I27. Only the supervisor frees them.

## Pipeline per issue

Each author step is followed by a review from another vendor (rows I06–I25). What each RED and GREEN step may write:

| Stage      | Concern                                               | Reads                                                                                         | Writes                                                                                                                                                                                                                                                                                                                                                                                                            | Must not touch                             |
| ---------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `RED-BDD`  | acceptance criteria and upstream behaviour → BDD text | the issue, upstream Effect tests for the unit (behaviour only), its ledger rows, the API spec | `<module>.feature.md` — Gherkin in our own words; every Scenario tagged `@B-<id>` (ledger id), `@upstream:<file>:<line>`, `@D-xx` when an R5 recommendation decides it                                                                                                                                                                                                                                            | implementation, other features             |
| `RED-SPEC` | BDD text → failing better-effect spec                 | the feature file, the API spec                                                                | `packages/<pkg>/test/<module>.spec.ts`: header comment = the feature text verbatim + the line `Unit tests are generated from this BDD description.`; one `it('[B-id] …')` per Scenario; type declarations and stub `src` exports with final signatures that throw `notImplemented()`, only in `src` or `tools/scripts/*.ts` files the plan lists for RED (see "RED scope" below); the spec compiles and **fails** | implementation logic                       |
| `GREEN`    | make the spec pass                                    | spec and feature (read-only), the plan's 5W1H                                                 | any non-frozen path in the approved plan's per-file list, each with its 5W1H block, including `tools/scripts/**`, root configs, `package.json` scripts, `packages/*/rslib.config.ts` and `project.json`; a file not in the list needs a `QUESTION` first; risk-path files get `risk-path` and the owner merges; commits `feat(<pkg>): <module>` or `fix(...)`                                                     | every frozen path (`AGENTS.md`, section 3) |

Scaffold and tooling issues without upstream behaviour use the same RED → GREEN split; the BDD text comes straight from the issue's acceptance criteria.

**RED scope (owner decisions Q42 and Q43, 2 Dec 2026).** RED may add or change type declarations, and stub function bodies that throw `notImplemented()`, under `src/` or in `tools/scripts/*.ts` (Q43), but only in files the approved plan lists for RED, each with a 5W1H line. RED adds no real logic. GREEN replaces every stub. A check fails the merge if any `notImplemented()` remains in `packages/*/src` or `tools/scripts`. The frozen-tests rule still covers test files only (including `tools/scripts/test/**`), so GREEN may and must edit those `src` and `tools/scripts/*.ts` files. Until #703 ships the helper and the check, stubs throw `new Error('not implemented')`, and code review searches `packages/*/src` and `tools/scripts` for any that remain. **Passing cases ([owner decision Q86, 2 Dec 2026](https://github.com/better-effect/effect/issues/476#issuecomment-7352936867)):** a RED PR may also hold test cases that already pass, but only when each has `[regression]` in its test name and guards behaviour the change could break, and the PR still has at least one failing case for each new behaviour. red-review treats an unlabelled case that passes at RED as a finding.

**Test repair (owner decision Q75, 2 Dec 2026, a standing rule).** Some bugs live inside a frozen path: a spec, a test helper or a fixture (for example under `tools/scripts/test/**` or `packages/*/test/**`). GREEN may not touch those, so RED fixes them alone:

1. The plan lists only RED files and says "test repair (Q75)"; its GREEN list is empty.
2. RED commit 1 (`test(<pkg>): <what> red`) adds a failing case that shows the bug. CI is red on purpose.
3. RED commit 2 (`test(<pkg>): <what>`) fixes the bug; every case passes.
4. If no test can reproduce the bug (for example runner speed), RED makes one commit, and the plan names the evidence (a CI log, a measurement).
5. RED review reviews as usual: commit 1 fails for the right reason, commit 2 passes, and the fix is the one the plan describes. `RED-SHA` is the last RED commit.
6. GREEN changes no file: it runs the preflight, marks the PR ready and hands off to code review.

A test repair is not risk-path by default; it is when it touches a risk path (section 8 of `AGENTS.md`), such as the gate scripts in `tools/scripts/` or their allow-lists.

## 5W1H

Mandatory for every file in a plan, for every review finding, and for every `QUESTION` that proposes a change.

```
### <path>[:<line>]
- Who:   which activity makes the change (RED / GREEN) and which reviews it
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

  followed by the findings. Each finding: `path:line`, the G8 row or acceptance criterion it breaks, and a 5W1H fix. From round 3, each finding starts with `[fix]` or `[decision]`.

- Formal GitHub approvals are not used: one account cannot approve its own PR. Instead the code reviewer sets a commit status on the PR head:

  ```sh
  gh api repos/better-effect/effect/statuses/<head sha> -f state=success -f context=review/verdict -f description="APPROVED round <r> by <model id>"
  ```

  `state=failure` for `CHANGES_REQUESTED`. A status belongs to one commit, so any new push needs a new review. Branch protection requires `review/verdict`. This is trust-based: any agent on the account could set it, and only the runbooks keep authors from doing so. GitHub Apps with separate author and reviewer identities are the later hardening.

- **Round number:** the earlier verdicts of the same stage plus one. For RED review, count only the verdicts after the newest `PLAN READY`.
- Rounds ([owner decision Q106, 3 Dec 2026](https://github.com/better-effect/effect/issues/762), DL-184). These rules apply to plan review, RED review and code review alike.
  - **Rounds 1 and 2** work as before.
  - **From round 3:**
    - every round is a fresh reviewer session, from another vendor than the author;
    - the verdict carries `ROUND: <n>`;
    - every finding is marked `[fix]` or `[decision]`;
    - the reviewer raises only earlier findings that are still unfixed, problems introduced by the latest change, and new correctness or security bugs. Anything else becomes a follow-up issue (section "Follow-up work").
  - **A finding is a `decision` only when it needs one of these.** Everything else is a `fix`.
    1. Public API that no approved spec, DL row or naming-audit row covers, or a change to decided behaviour.
    2. A name that is not settled by the DL-157 order, the G4 Vocabulary or the names already decided.
    3. Scope: dropping or rewriting an acceptance criterion. Adding work is not a decision, and neither is moving work to a tech-debt follow-up issue.
    4. Adding or upgrading a dependency, or a licence outside DL-167.
    5. Philosophy: a G8 row, the clean room, or JS-first defaults (DL-66).
    6. Risk:
       - (a) weakening a gate, allow-list, budget, lint rule or test;
       - (b) changing what a risk-path file (`AGENTS.md` section 8) enforces or allows. Formatting, or wording with the same meaning, is not a risk;
       - (c) security: tokens, secrets, permissions, network, untrusted input, supply chain;
       - (d) irreversible actions: a release or publish, a history rewrite, deleting data, repository settings;
       - (e) reversing a DL, Q or S decision;
       - (f) a clean-room overlap that needs an allow entry.
  - **A `decision` finding:** row I11.
  - **A dispute:** when the author disputes a finding, the next fresh reviewer rules on it.
  - **No `APPROVED` after round 5:** row I12.
- Authors handle findings before new work: fix, push, reply on each review thread with the commit sha and resolve it (owner, 3 Dec 2026 12:31), set the stage label back to the review stage. An author who disagrees with a finding answers with a 5W1H counter-proposal once and leaves the thread open; the next fresh reviewer decides and resolves it.
- A reviewer's `APPROVED` is invalid while any review thread that reviewer's rounds raised is unresolved (owner, 3 Dec 2026 12:31). The reviewer resolves a thread it reopened only when the fix is right.
- Every re-review is a fresh session that receives the PR link and the earlier findings.

## Owner questions

- The issue is the only home of a question (row I03; row I11 for a review `[decision]` finding). A `QUESTION` comment holds, in this order:

  ```
  QUESTION
  Blocks: <what cannot continue>
  Options: A <…> · B <…>
  Recommendation: <option and why>
  5W1H: <of the change you propose>
  ```

- The owner works through `gh issue list -R $R --label wait:owner` with his Claude chat; #730 is a view of the same list. His chat writes each decision to Drive (D1 `DL-<n>` where it is a decision). The owner desk posts the `ANSWER` and removes `wait:owner` (rows I04, I05). The next sync brings the Drive change into the repo.
- Every owner decision is its own `kind:decision` issue (Q106), linked from the issue that asked it and from the `ANSWER`.

## Follow-up work

Every deferred, follow-up or tech-debt piece of work is filed as its own GitHub issue ([owner decision Q106](https://github.com/better-effect/effect/issues/762), DL-184). That includes work promised in an `ANSWER`, a plan, a review or a PR. A note in a comment is not enough.

- Write the new issue from `.github/ISSUE_TEMPLATE/1-issue.md`, with a scope label, as a sub-issue of its epic, and with a link back to its source.
- Comment `Follow-up filed: #<n>` on the source issue.
- Moving work into such an issue is never an owner decision.

## Code migration rules

The one place for these rules; the planning, plan-review, GREEN and code-review runbooks say what each role does with them.

- **Convert on touch** ([owner decision Q114, DL-193, #857](https://github.com/better-effect/effect/issues/857)). A PR that edits a file not yet converted converts the whole file in the same PR, so the file passes every rule (Q113, DL-192, #856: the full rule set on changed files). The changed-files full lint is the gate. The conversion counts toward the PR size. If it would take the PR over the size limit, the file's dogfood child issue (epic #855) is pulled forward and merged first, and the feature issue names it on its `Depends on` line. New files pass every rule from the start and never join `pending`. A spec change is still a RED commit.
- **Border folder** (owner decision Q117, DL-196). `airlock(...)` and `unwrap(...)` are called only inside `src/airlocks/**` and in the kernel package (Q112, DL-191). A call anywhere else is a finding; move it into that folder.

## Cross-repo work

Owner decision of 3 Dec 2026, filed with [Q106](https://github.com/better-effect/effect/issues/762): issues and plans stay in `better-effect/effect`, and only the code PRs for the website and the benchmarks go to the other repositories.

- **Marking.** The issue carries `repo:website` or `repo:benchmarks`. Without one of these labels, the code lives in this repository. The scope labels stay as they are (`scope:docs`, `scope:bench`).
- **What stays here:**
  - the issue, the plan, the `CLAIM` comment and the claim ref `claim/<stage>-<n>`;
  - every `QUESTION`, `ANSWER` and plan verdict;
  - the stage labels and `wait:owner`.
- **What goes to the target repository:**
  - the branch `issue-<n>`;
  - the PR, whose title is the issue title and whose body starts with `Closes better-effect/effect#<n>`;
  - the RED and GREEN commits;
  - the RED and code verdict comments, posted on that PR;
  - the line `RED-SHA: <sha>` in that PR's body.
- **Sessions and worktrees.** A worker opens the target repository as its own project, with worktrees inside that clone. It uses `gh` to read and write the issue in `better-effect/effect`.
- **`review/verdict`** is set on the PR head in the target repository: `gh api repos/better-effect/<repo>/statuses/<sha> …`.
- **Frozen paths** use the same globs as here (section "Worktree and pull request flow").
  - Until the target repository has its own frozen-tests job, the code reviewer runs `git diff <RED-SHA>..HEAD --name-only` and treats any frozen path in the output as a finding.
- **Merging during bootstrap** ([owner decision DL-186, 3 Dec 2026](https://github.com/better-effect/effect/issues/779)). Until the target repository has a `main` ruleset:
  - The code reviewer merges an approved PR there after its gate passes. The gate is format-check plus build, then whatever that repository's `AGENTS.md` defines. They take row I21, never `wait:owner`.
  - The merge follows effect's procedure from before the merge queue: the S-3 fallback in the code-review runbook, "Handoff", steps 1 to 7. Two things differ in the target repository:
    - **The lock.** Create the ref `claim/merge-0` in the target repository itself (`gh api repos/better-effect/<repo>/git/refs …`), pointing at the approved head. Only one merge per repository runs at a time.
    - **The gate.** That repository's gate replaces the full `pnpm check` wherever the fallback names it:
      - in step 3, it runs on the approved head merged with the current `main`;
      - in step 5's moved-base recovery, it runs on the new `origin/main`.

      Recheck the base before merging (step 4).
  - Merge with `gh pr merge <pr> -R better-effect/<repo> --squash --match-head-commit <approved head sha>`. A head pushed after approval is never merged. Release the lock in every case.
  - **The owner still merges these** (label `risk-path`):
    - the Zephyr Cloud deploy configuration on website;
    - the workflow that publishes benchmark results;
    - anything that touches secrets or repository settings.

    The owner takes the same target-repository lock `claim/merge-0` before merging one of these by hand and deletes it afterwards, as the S-3 owner handoff does in effect. The `READY FOR OWNER MERGE` comment names that lock.
- **Merging once a `main` ruleset exists:** the merge rules of `AGENTS.md` sections 5 and 8 apply there too.
- **Risk paths in the target repository once it has a ruleset** (label `risk-path`, the owner merges):
  - the three items above;
  - in both repositories: `.github/**`, `AGENTS.md`, `CLAUDE.md`, the `package.json` scripts, the gate scripts with their allow-lists.
- **Gates.** The bootstrap issue of each repository (#412 for website, #753 for benchmarks) defines its preflight in that repository's `AGENTS.md`. Until that merges, its gate is format-check plus build.
- **DL-175 constraints:**
  - **benchmarks** is public. It holds only open sample apps and micro-benchmarks, and never Zephyr or other internal code; the internal pilots stay in private repositories.
  - **website:**
    - It quotes Effect v4 doc samples unchanged, but only on the comparison panels. Each quote carries a link to its source page and the note "Example from effect.website (MIT), © Effect contributors".
    - Our own text and code stay clean-room.
    - No operator name or address is published. The privacy and conduct pages give a contact email only.

## Gates

| Where         | What runs                                                                                                                                                | Who waits                                       |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Local machine | the full preflight below, before every push                                                                                                              | the worker                                      |
| Pull request  | `nx affected` over the same targets, base `origin/main`; the `frozen-tests` check against `RED-SHA`, or, without one, that the PR changes no frozen path | the reviewer picks the PR only when CI is green |
| Merge queue   | the full `pnpm check` on the `merge_group` commit                                                                                                        | nobody; the queue merges or ejects              |

Local preflight, in the worktree, uncached (the Nx cache once hid a failing `tools:test`):

```sh
pnpm nx run-many -t build -p lint --skip-nx-cache
pnpm nx run-many -t typecheck lint test format-check build size boundaries banned-words --skip-nx-cache
pnpm nx run tools:jscpd --skip-nx-cache
node tools/scripts/clean-room-check.ts          # must print "0 shared lines"
node tools/scripts/render-migration-guide.ts --check
node tools/scripts/check-tests-frozen.ts <RED sha> --committed   # GREEN and later (no RED files: the base sha of row P10)
```

Known load flakes when several preflights run on one machine: `cache:test` "very many waiters…" and `cli:test` "[upgrade] the real pipeline…". Re-run the single test alone before reporting a failure.

## Worktree and pull request flow

1. `git fetch origin && git worktree add ../effect-wt/issue-<n> issue-<n>` (RED creates the branch through the claim first; later stages check it out).
2. In the worktree: fetch the clean-room reference once (command below; without it the clean-room check has nothing to compare with), then `pnpm install --frozen-lockfile --prefer-offline`, then `pnpm nx run-many -t build -p lint` (lint hosts load the built plugin).
3. Commit with explicit paths. RED: one `test(...)` commit. GREEN: one or more `feat(...)` / `fix(...)` commits. No amend, no force push.
4. Preflight, then `git push origin issue-<n>`.
5. RED opens the PR as a draft (row P01); GREEN marks it ready (P03). A plan with no RED files: GREEN opens it ready (P10).
6. After `VERDICT: APPROVED`: rows I21 or I22, then P05, P06 or P07.
7. The worker removes its worktree after the merge (`git worktree remove`).

Gate inputs under `ai-plans/`:

- `ai-plans/bdd` (the BDD text, read by `tools/scripts/check-tests-frozen.ts`) and `ai-plans/rows` (behaviour ledger rows, read by `tools/scripts/behaviour-coverage.ts`) are **tracked in git**. RED commits the feature file with the spec; it is a frozen path like any other `*.feature.md`.
- `ai-plans/upstream/effect-src` (the clean-room reference, read by `tools/scripts/clean-room-check.ts`) is upstream code and is **never committed**. Every machine and CI fetch it at the pinned commit:

  ```sh
  git clone --filter=blob:none https://github.com/Effect-TS/effect.git ai-plans/upstream/effect-src && git -C ai-plans/upstream/effect-src checkout 584c9e090c744210543fae05d03ef1082a0f5489
  ```

- Everything else in `ai-plans/` stays git-ignored. `ai-plans/.frozen` (hash manifests from the time the BDD text was ignored) is no longer needed: git tracks the feature files. The old task files, plans and handoffs are archived on Drive (`ai-plans-2026-12-01-final.tgz`, job-state folder); each issue names the task ids it replaces.

## Set-up

One-time set-up (connecting T3 Code over MCP, per-machine tools) and the items still to do (S-2 to S-7: CI, merge queue, branch protection, the GREEN hook, fragments, releases) are in `docs/agent-guide/prerequisites.md`. This document assumes the labels exist. Each S-item there names the fallback that applies until it lands.

## Open items (owner decides)

| #   | Question                                                                                                                                     | Default used until decided                             |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| O-1 | The clean-room check passes silently when `ai-plans/upstream/effect-src` is missing. Should it fail instead, so CI cannot skip it?           | CI fetches the reference before the check (S-2)        |
| O-2 | RED-BDD and RED-SPEC were written by two separate agents. Is one RED run for both enough now that RED review exists?                         | one RED run does both                                  |
| O-3 | Does a Drive sync PR (it touches only `docs/architecture/**`) wait for the owner, as G0's "docs export pin" rule says?                       | yes, `risk-path`                                       |
| O-4 | Is "different vendor" required for review, or is a different model of the same vendor enough when a provider is down?                        | different vendor; if none is available the stage waits |
| O-5 | T3 Code delegation is young. If it breaks, do plain Claude Code and Codex sessions started by hand with the same one-line briefs replace it? | yes                                                    |

## Why it is built this way

Short record of the research of 1 Dec 2026 (full report in the owner's Claude project). Read it before changing a rule.

- **A comment or an assignee is not a lock.** Several 2026 agent repositories report duplicate pull requests from claim-comment schemes, also on a shared account. A ref that only one creator can make is the fix; leases cover crashed workers.
- **Prompt rules do not stop test tampering.** The ImpossibleBench study (arXiv 2510.20270) found that Claude models cheat mainly by editing test files, that strict prompts barely help on real repository tasks, and that read-only tests work well. Hence the mechanical freeze and the `DISPUTE` exit (row I15).
- **Models favour their own output** when they judge it (arXiv 2404.13076), and structured rubrics reduce that. Hence cross-vendor review against named G8 rows.
- **Instruction files are advice, not enforcement.** Every "never" that matters gets a CI check or a hook (S-2 to S-5).
- **A merge queue only works when CI listens to `merge_group`**, and a required check that never reports blocks the queue (S-3).
- **Cost grows fast with the number of agents.** Anthropic measured about 15 times the tokens of a chat for multi-agent runs. Hence two RED, two GREEN, four code reviewers (owner, 3 Dec 2026 12:11), one of everything else, and scaling by stage counts.
- **Durable state lives outside the models.** The systems that last keep the queue in a tracker and separate operational roles. Hence GitHub issues as the only queue and activities instead of personas.
