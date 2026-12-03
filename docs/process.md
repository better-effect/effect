# Process — how better-effect is built

Source of truth for _what_ to build: the GitHub issues and epics of this repository (one issue = one concern = one pull request; epics group them, see the `epic:E1..E12` labels) and `docs/architecture/` (a read-only mirror of the Google Drive documents; Drive is the master of specs and decisions). Source of truth for _how_: this file, `AGENTS.md` (the rules every agent loads) and the runbooks in `docs/agent-guide/runbooks/`. API tracking per package: `docs/api-map/`.

This version replaces the single-orchestrator process of 30 Nov 2026. It records the owner's decisions of 1 Dec 2026 and the findings of the research pass of the same day (section "Why it is built this way").

## Goal

1. Nx + pnpm monorepo `@better-effect/{core,schedule,cache,wire,test}` — enough to replace every Effect use in zephyr-iac-ephemeral PR #55 (`lambda/stripe-webhook-router`).
2. `eslint-plugin-yagni-effect` — migration **lint + autofix** (Effect → better-effect) and an enforcer rule set; runs in ESLint 10, oxlint (jsPlugins) and rslint; `yagni-effect migrate` CLI runs the lint → fix → typecheck loop to a fixpoint.
3. `docs/migration/effect-to-better-effect.md` — covers only what the fixers can't, every rule message links into it.
4. Router migrated on branch `refactor/stripe-router-better-effect` (off PR #55 head `5e583e2`), better-effect from offline tarballs, rslib bundle kept.

## The team: activities, not fixed agents

Work is split into eight activities. Any session can take an activity when it is given that activity's runbook. Sessions run on several machines (T3 Code threads, Claude Code in VS Code, the owner's and teammates' computers) and coordinate only through GitHub. There is no central dispatcher: the supervisor only puts ready issues into the queue (intake), and each worker picks and claims its own.

| Activity    | Runbook          | Produces                                             | Default model (vendor)       | Sessions at start |
| ----------- | ---------------- | ---------------------------------------------------- | ---------------------------- | ----------------- |
| Supervisor  | `supervisor.md`  | intake, models, stage counts, freed stale claims     | `claude-opus-5-5` (Claude)   | 1                 |
| Sync        | `sync.md`        | `docs/architecture` sync PR, refreshed issue sources | `claude-sonnet-5-5` (Claude) | 1                 |
| Planning    | `planning.md`    | the plan in the issue: files, 5W1H per file, G8 rows | `claude-opus-5-5` (Claude)   | 1                 |
| Plan review | `plan-review.md` | plan verdict                                         | `gpt-6.2-sol` (OpenAI)       | 1                 |
| RED         | `red.md`         | BDD text, failing spec, RED commit, draft PR         | `claude-sonnet-5-5` (Claude) | 2                 |
| RED review  | `red-review.md`  | RED verdict, the frozen RED sha                      | `gpt-6.2-sol` (OpenAI)       | 1                 |
| GREEN       | `green.md`       | implementation commits, fixes for review findings    | `claude-sonnet-5-5` (Claude) | 2                 |
| Code review | `code-review.md` | code verdict, `review/verdict` status, queue entry   | `gpt-6.2-sol` (OpenAI)       | 1                 |

- The reviewer of an artifact is always a model from a different vendor than its author. The supervisor may change any model in the table, but never breaks this rule.
- Codex (`gpt-6.2-sol`, OpenAI) is the permanent code reviewer; the team no longer uses Gemini (owner decision Q3, 2 Dec 2026).
- Every runbook has the same five parts: Trigger, Pick and claim, Steps, Done, Handoff.
- A delegated T3 session receives only its prompt. That is why each runbook is complete on its own and a brief is one line: the activity, the worker id, and "read `AGENTS.md` and `docs/agent-guide/runbooks/<activity>.md`".
- Start small. Multi-agent runs cost many times the tokens of one session. The supervisor recommends another worker only for a stage where issues pile up.

## Issue state machine

The stage of an issue is one `stage:*` label. Exactly one is set at any time. Only the activity named in "Moved on by" changes it.

| Label               | Meaning                                   | Taken by    | Moved on by → next                                    |
| ------------------- | ----------------------------------------- | ----------- | ----------------------------------------------------- |
| `stage:plan`        | issue exists, plan missing or sent back   | Planning    | Planning → `stage:plan-review`                        |
| `stage:plan-review` | plan waits for its review                 | Plan review | Plan review → `stage:red`, or back to `stage:plan`    |
| `stage:red`         | plan approved, failing tests missing      | RED         | RED → `stage:red-review`                              |
| `stage:red-review`  | RED commit waits for its review           | RED review  | RED review → `stage:green`, or back to `stage:red`    |
| `stage:green`       | tests frozen, implementation missing      | GREEN       | GREEN → `stage:code-review`                           |
| `stage:code-review` | PR waits for its review                   | Code review | Code review → `stage:merge`, or back to `stage:green` |
| `stage:merge`       | approved; in the merge queue or risk-path | nobody      | the merge closes the issue                            |

An open issue without a stage label is not in the queue yet. It enters through the supervisor's intake (`docs/agent-guide/runbooks/supervisor.md`, step 3a), unless it was created with `stage:plan`.

**Every open PR closes an issue that has a stage label.** A worker only finds work through a stage label, so a PR without one has no worker to finish it. A PR made outside the pipeline (a helper, an owner request, a sync) gets its own issue, which enters at `stage:code-review`. The supervisor checks this on every pass (step 5b).

```mermaid
stateDiagram-v2
    direction LR
    [*] --> plan: supervisor intake (3a)
    plan --> plan_review: Planning · claude-opus-5-5
    plan_review --> red: Plan review · gpt-6.2-sol APPROVED
    plan_review --> plan: CHANGES_REQUESTED
    red --> red_review: RED · claude-sonnet-5-5
    red_review --> green: RED review · gpt-6.2-sol APPROVED
    red_review --> red: CHANGES_REQUESTED
    green --> code_review: GREEN · claude-sonnet-5-5
    code_review --> green: CHANGES_REQUESTED, CI RED, MERGE CONFLICT
    code_review --> merge: Code review · gpt-6.2-sol APPROVED
    merge --> [*]: not risk-path, code review merges (S-3 fallback)
    merge --> [*]: risk-path, owner-merge label, owner merges
    merge --> code_review: new commit after approval
    plan: stage plan
    plan_review: stage plan-review
    red: stage red
    red_review: stage red-review
    green: stage green
    code_review: stage code-review
    merge: stage merge
    note right of code_review
        Flags stop any stage. blocked: owner ANSWER.
        blocked-by-decision: a review finding waits for the owner.
        needs-human: five failed rounds or two freed claims.
        red-dispute: GREEN stops and RED answers.
        A stage is pickable only when every Depends-on issue is closed.
    end note
```

The arrow labels name the activity and its default model (table above). The rule is a different vendor for each author/reviewer pair, so the supervisor may swap models as long as that holds.

Flags that sit next to the stage label:

| Label                 | Set by                 | Effect                                                                          |
| --------------------- | ---------------------- | ------------------------------------------------------------------------------- |
| `blocked`             | any activity           | nobody picks the issue until the owner answers and removes the label            |
| `red-dispute`         | GREEN                  | GREEN stops; RED fixes the test in a new RED commit or rejects the dispute      |
| `blocked-by-decision` | a reviewer             | a `decision` finding waits for the owner's `ANSWER` (Q106)                      |
| `needs-human`         | a reviewer, supervisor | five review rounds failed (Q106), or a claim was freed twice; the owner decides |
| `risk-path`           | the PR author          | agents review; the owner merges                                                 |

An issue with `blocked`, `blocked-by-decision`, `red-dispute` (for GREEN) or `needs-human` is never picked. Dependencies count too: an issue is picked only when every issue in its "Depends on" line is closed.

## Claiming

All agents may share one GitHub account, so an assignee or a comment cannot be a lock. The lock is a Git ref created through the GitHub API, which refuses to create a ref that exists. Commands are in `AGENTS.md`, section 4.

- Claim ref: `claim/<stage>-<n>`. First RED run: creating the work branch `issue-<n>` is the claim, and the same branch carries the work to the merge.
- A second RED run on the same issue (a retake after an expired lease, a `red-dispute`, a sent-back review) claims with `claim/red-<n>`, because `issue-<n>` exists already.
- The claim comment is for people and for the lease: `CLAIM stage=<stage> worker=<login>/<machine>/<slot> model=<model id> lease-until=<UTC ISO time>`.
- Lease: 60 minutes, extended by editing the comment at least every 30 minutes.
- Release: the worker deletes its claim ref at handoff, when blocked, and when it stops. The work branch is deleted by GitHub after the merge.
- Stale claims: the supervisor deletes a claim ref whose lease has expired, and posts `RELEASED stage=<stage> worker=<id> reason=lease-expired`. The next worker continues on `issue-<n>`. A claim freed twice on the same issue and stage gets `needs-human`.

## Worker loop and liveness

Owner decision Q47 (2 Dec 2026).

**Worker loop.** A worker never ends just because one pass found no work.

1. Every pass starts from a fresh `git fetch origin` (a worktree on `origin/main`) and then checks the queue: the worker's earlier issues first, then new ones.
2. If the pass finds work, the worker claims and does it. The next pass starts again at step 1.
3. If the pass finds no work, the worker waits 3 minutes (`sleep 180` in the shell), then goes back to step 1.
4. After 30 minutes in a row with no work, the worker ends its turn with the line `IDLE <activity> <worker-id> since <UTC time>`, the time the idle period began. The thread stays idle and resumable; nobody stops or archives it. The supervisor wakes it when its stage has work.

A worker that is waiting holds no claim. It releases its claim at handoff, when blocked and when it stops, as before. Claims keep their 60-minute lease (section "Claiming").

**Liveness.** The supervisor checks every worker thread on every pass:

| Thread state                                             | Meaning | Supervisor action                                                                |
| -------------------------------------------------------- | ------- | -------------------------------------------------------------------------------- |
| running, last activity 15 minutes ago or less            | alive   | none                                                                             |
| running, last activity more than 15 minutes ago          | stuck   | interrupt it, restart it with fresh context, free its claims whose lease expired |
| completed, last message has an `IDLE` line               | idle    | wake it (fresh context) when its stage has pickable work                         |
| failed, interrupted, or completed without an `IDLE` line | dead    | free its claims, restart it with fresh context                                   |

"Restart with fresh context" means a new turn that gets only the worker brief (`supervisor.md`, step 5), not the earlier conversation.

## Pipeline per issue

One issue runs through these steps. Each author step is followed by a review from another vendor.

1. **Sync** keeps `docs/architecture` equal to Drive and tells the planner which issues a changed doc touches.
2. **Planning** fills the issue template: acceptance criteria as Given/When/Then, the list of every file the PR will touch with a 5W1H block per file, the G8 rows that apply and how, the review focus. It aims for at most 1000 changed lines per PR (hard limit 2000, generated code excluded) and splits into more issues only above 2000 or when there is more than one concern.
3. **Plan review** checks the plan against the Drive mirror and G8: criteria testable, file list complete, rows complete, one concern, dependencies named.
4. **RED** writes the BDD text and the failing spec (table below), plus the type declarations and `notImplemented()` stubs under `src/` or in `tools/scripts/*.ts` that the plan lists for RED, commits `test(<pkg>): <module> red`, opens the draft PR.
5. **RED review** checks that the tests state the acceptance criteria and nothing else, fail for the right reason, and cover valid, invalid and exceptional paths. On approval it writes `RED-SHA: <sha>` into the PR body. From then on the frozen paths are locked.
6. **GREEN** makes the spec pass with changes to non-frozen paths in the approved plan's per-file list only (each file with its 5W1H block), runs the preflight, marks the PR ready.
7. **Code review** reviews whole files against G8, sets `review/verdict`, and on approval adds the PR to the merge queue.
8. **Merge queue** runs the full `pnpm check` on main plus the PR and squash-merges (the repository allows squash merges only). The RED and GREEN commits stay visible in the PR.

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
  - **A `decision` finding:** the reviewer posts a `QUESTION` in the owner template (section "Blocked questions") and adds `blocked-by-decision`. The author keeps working on the `fix` findings meanwhile.
  - **A dispute:** when the author disputes a finding, the next fresh reviewer rules on it.
  - **No `APPROVED` after round 5:** the reviewer adds `needs-human` with a summary of what keeps failing, the findings per round, and one recommended way out.
  - **Restart:** the issues that were parked at `needs-human` under the old two-round limit restart at round 3 once this rule is merged.
- Authors handle findings before new work: fix, push, answer each finding with the commit sha, set the stage label back to the review stage. An author who disagrees with a finding answers with a 5W1H counter-proposal once; the next fresh reviewer decides.
- Every re-review is a fresh session that receives the PR link and the earlier findings.

## Blocked questions

- The issue is the only home of a question. Format and steps: `AGENTS.md`, section 6.
- The owner works through them in batch with his Claude chat: `gh issue list --label blocked`, `--label red-dispute`, `--label needs-human`. Claude writes each decision to Drive (D1 `DL-<n>` where it is a decision), posts the `ANSWER` comment and removes the label. The next sync brings the Drive change into the repo.
- Workers re-check their earlier issues at the start of every pass.
- Every owner decision is filed as its own GitHub issue (Q106), linked from the issue that asked it, as well as recorded in the `ANSWER` comment.

## Follow-up work

Every deferred, follow-up or tech-debt piece of work is filed as its own GitHub issue ([owner decision Q106](https://github.com/better-effect/effect/issues/762), DL-184). That includes work promised in an `ANSWER`, a plan, a review or a PR. A note in a comment is not enough.

- Write the new issue from `.github/ISSUE_TEMPLATE/1-issue.md`, with wave, scope and epic labels and a link back to its source.
- Comment `Follow-up filed: #<n>` on the source issue.
- Moving work into such an issue is never an owner decision.

## Cross-repo work

Owner decision of 3 Dec 2026, filed with [Q106](https://github.com/better-effect/effect/issues/762): issues and plans stay in `better-effect/effect`, and only the code PRs for the website and the benchmarks go to the other repositories.

- **Marking.** The issue carries `repo:website` or `repo:benchmarks`. Without one of these labels, the code lives in this repository. The scope labels stay as they are (`scope:docs`, `scope:bench`).
- **What stays here:**
  - the issue, the plan, the `CLAIM` comment and the claim ref `claim/<stage>-<n>`;
  - every `QUESTION`, `ANSWER` and plan verdict;
  - the stage labels and the flags.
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
  - The code reviewer merges an approved PR there after its gate passes. The gate is format-check plus build, then whatever that repository's `AGENTS.md` defines. These PRs get no `owner-merge`.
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

| Where         | What runs                                                                                         | Who waits                                       |
| ------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Local machine | the full preflight below, before every push                                                       | the worker                                      |
| Pull request  | `nx affected` over the same targets, base `origin/main`; the frozen-tests check against `RED-SHA` | the reviewer picks the PR only when CI is green |
| Merge queue   | the full `pnpm check` on the `merge_group` commit                                                 | nobody; the queue merges or ejects              |

Local preflight, in the worktree, uncached (the Nx cache once hid a failing `tools:test`):

```sh
pnpm nx run-many -t build -p lint --skip-nx-cache
pnpm nx run-many -t typecheck lint test format-check build size boundaries banned-words --skip-nx-cache
pnpm nx run tools:jscpd --skip-nx-cache
node tools/scripts/clean-room-check.ts          # must print "0 shared lines"
node tools/scripts/render-migration-guide.ts --check
node tools/scripts/check-tests-frozen.ts <RED sha> --committed   # GREEN and later
```

Known load flakes when several preflights run on one machine: `cache:test` "very many waiters…" and `cli:test` "[upgrade] the real pipeline…". Re-run the single test alone before reporting a failure.

## Worktree and pull request flow

1. `git fetch origin && git worktree add ../effect-wt/issue-<n> issue-<n>` (RED creates the branch through the claim first; later stages check it out).
2. In the worktree: fetch the clean-room reference once (command below; without it the clean-room check has nothing to compare with), then `pnpm install --frozen-lockfile --prefer-offline`, then `pnpm nx run-many -t build -p lint` (lint hosts load the built plugin).
3. Commit with explicit paths. RED: one `test(...)` commit. GREEN: one or more `feat(...)` / `fix(...)` commits. No amend, no force push.
4. Preflight, then `git push origin issue-<n>`.
5. RED opens the PR as a draft: title = issue title, body = `Closes #<n>`, the gate results, and later the `RED-SHA:` line. GREEN marks it ready.
6. After `VERDICT: APPROVED` the code reviewer runs `gh pr merge <pr> --squash --auto`, unless the PR is `risk-path`.
7. The worker removes its worktree after the merge (`git worktree remove`).

Gate inputs under `ai-plans/`:

- `ai-plans/bdd` (the BDD text, read by `tools/scripts/check-tests-frozen.ts`) and `ai-plans/rows` (behaviour ledger rows, read by `tools/scripts/behaviour-coverage.ts`) are **tracked in git**. RED commits the feature file with the spec; it is a frozen path like any other `*.feature.md`.
- `ai-plans/upstream/effect-src` (the clean-room reference, read by `tools/scripts/clean-room-check.ts`) is upstream code and is **never committed**. Every machine and CI fetch it at the pinned commit:

  ```sh
  git clone --filter=blob:none https://github.com/Effect-TS/effect.git ai-plans/upstream/effect-src && git -C ai-plans/upstream/effect-src checkout 584c9e090c744210543fae05d03ef1082a0f5489
  ```

- Everything else in `ai-plans/` stays git-ignored. `ai-plans/.frozen` (hash manifests from the time the BDD text was ignored) is no longer needed: git tracks the feature files. The old task files, plans and handoffs are archived on Drive (`ai-plans-2026-12-01-final.tgz`, job-state folder); each issue names the task ids it replaces.

## Set-up

One-time set-up (labels, the status issue, connecting T3 Code over MCP, per-machine tools) and the items still to do (S-2 to S-7: CI, merge queue, branch protection, the GREEN hook, fragments, releases) are in `docs/agent-guide/prerequisites.md`. This document assumes the labels exist. Each S-item there names the fallback that applies until it lands.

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
- **Prompt rules do not stop test tampering.** The ImpossibleBench study (arXiv 2510.20270) found that Claude models cheat mainly by editing test files, that strict prompts barely help on real repository tasks, and that read-only tests work well. Hence the mechanical freeze and the `red-dispute` exit.
- **Models favour their own output** when they judge it (arXiv 2404.13076), and structured rubrics reduce that. Hence cross-vendor review against named G8 rows.
- **Instruction files are advice, not enforcement.** Every "never" that matters gets a CI check or a hook (S-2 to S-5).
- **A merge queue only works when CI listens to `merge_group`**, and a required check that never reports blocks the queue (S-3).
- **Cost grows fast with the number of agents.** Anthropic measured about 15 times the tokens of a chat for multi-agent runs. Hence two RED, two GREEN, one of everything else, and scaling by stage counts.
- **Durable state lives outside the models.** The systems that last keep the queue in a tracker and separate operational roles. Hence GitHub issues as the only queue and activities instead of personas.
