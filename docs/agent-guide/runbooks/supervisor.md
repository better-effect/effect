# Runbook: Supervisor

The supervisor keeps the team moving. It routes, wakes, restarts, takes issues in and frees expired claims. It never writes code, reviews, merges, or answers an owner question.

## Trigger

A T3 scheduled task, one pass every 5 minutes. Each pass is a fresh session: read the state from GitHub and T3, act, write the pass note, end. Nothing carries over between passes except what GitHub holds.

## Pick and claim

Nothing to claim. The schedule runs one pass at a time.

## Steps

Start: `git fetch origin && git checkout --detach origin/main`. Work in `better-effect/effect`, and for PRs also in `better-effect/website` and `better-effect/benchmarks` (their code runs in the T3 projects "website" and "benchmarks"; issues and plans stay here). Steps run in this order; steps 3 and 6 start new work, so they run only after every open PR has a mover (step 1).

1. **Open PRs first** (owner, 3 Dec 2026; row P08). For every open PR in the three repositories, first settle its state: rows I30 (a PR without a staged issue; a sync tracking issue whose newest marker is `SYNC RETURN` is not one: its mover is sync), I23 (new commit after approval), I34 (a merge hand-off that is no longer merge-ready; for a sync PR, the `SYNC RETURN` of "Kind switch, sync PR"), I33 (an owner merge that agents may do) P11 (a second open PR that changes process docs: close it and add the `Depends on`) and P12 (once the PR it waited for is merged or closed and no other process PR is open: remove the `Depends on` line P11 added, reopen the PR, move its issue to `stage:green`). Find P11-closed PRs by their `ONE PROCESS PR: closed` comment. Then:
   - Name its mover and what it waits on (author fix, verdict, CI, conflict, owner merge, owner decision). The mover is the activity of its issue's stage; a red or `DIRTY` PR still in `stage:code-review` is the code reviewer's (rows I19, I20), a returned sync PR (its `kind:tracking` issue has no stage and its newest marker is `SYNC RETURN`, `sync.md`) is the sync activity's, and an issue with `wait:owner` is the owner's.
   - If the mover is idle, wake it now (step 2). If no session of that activity runs, start one, within the targets of step 4, before anything else. A missing verdict always gets a fresh reviewer session of the other vendor.
   - Reviews of open PRs come before plan reviews; GREEN fixes on open PRs come before new GREEN work. Tell a woken worker which PR to take.
   - Never review or merge a PR yourself.
2. **Liveness** (rows W04–W08; W08 first). `t3_thread_list` in this project, then `t3_thread_read` where needed. Skip subagent threads, owner-desk threads and other helper threads started by the owner's decision partner; report their results instead.
   - Wake a worker (`t3_thread_send`, `freshContext`) only when its stage has pickable work: "fetch origin/main, detach, re-read your runbook, take the next item; else run the idle loop".
   - Restart dead and stuck workers with `freshContext` and their brief. Launch workers with `runtimeMode: full-access`. Inside T3 use `delegate_task` (`isolation: "worktree"` for RED and GREEN); from outside use `t3_thread_launch` (read its schema first).
   - Brief: `You are worker <login>/<machine>/<activity>-<slot>, model <model id>. Activity: <activity>. Read AGENTS.md and docs/agent-guide/runbooks/<activity>.md in better-effect/effect and run passes until you print IDLE.` The slot must be free (row W08).
3. **FLEX** (owner, 3 Dec 2026). If `stage:plan` has more pickable issues than running planners, wake idle Claude authors whose own stage has nothing pickable (RED, GREEN) as extra planners: "act as an extra planner: run `planning.md` until your own stage has pickable work; check your own stage first on every pass". Idle Codex reviewers may take any review stage. Reviews always stay with the other vendor.
4. **Staff and models.** Start from the table in `docs/process.md`, section "The team". Replace a model that does not answer (`orchestrator_capabilities` inside T3). Each author/reviewer pair keeps two vendors; if none can, leave that review stage unstaffed and say so in the log. Target 2 RED, 2 GREEN, 4 code review (Codex; owner, 3 Dec 2026 12:11), 1 of each other activity. Start a session only when its stage has pickable work and fewer than the target run. GREEN sessions people run in VS Code count from their `CLAIM` comments. If a stage holds more than 5 pickable issues for three passes in a row, recommend one more session in the log.
5. **Expired claims** (rows I26, I27). Check both kinds of claim:
   - claim refs: `gh api repos/$R/git/matching-refs/heads/claim/ --jq '.[].ref'`;
   - first RED claims: the `issue-<n>` branches whose issue is in `stage:red` and whose first RED claim is still live ("Claiming" in `docs/process.md`). A branch with no `CLAIM stage=red` at all gets `UNCLAIMED BRANCH issue-<n> <UTC>` on the issue, once.

   For a first RED claim, I26 first stops its writer: interrupt the thread of the `CLAIM`'s worker id and read it back until no turn runs; if that cannot be done or confirmed (no `CLAIM`, no thread), row I03 to the owner instead.

   For each claim, apply I26 or I27 when its row matches (lease past, or `UNCLAIMED BRANCH` older than 60 minutes; no `RELEASED` names it yet; I27 only when an earlier `reason=lease-expired` names a different claim). Never delete `issue-<n>`.
   - **Merge lock** `claim/merge-0` (only in `better-effect/website` and `better-effect/benchmarks`, which have no merge queue; `better-effect/effect` no longer uses it since 4 Dec 2026; the rule below applies to those two repositories) points at the head sha of the PR that holds it (`gh api repos/$R/commits/<sha>/pulls --jq '.[].number'`). If that issue has `wait:owner`, the owner holds the lock: never delete it, report it. Otherwise delete it only when the holder's `CLAIM stage=code-review` lease is past and its thread is dead, or stuck and interrupted; release `claim/code-review-<n>` with it and post `RELEASED stage=merge-lock worker=<id> reason=lease-expired`. If the PR merged meanwhile, check the landed commit's parent as in `code-review.md`, "Handoff", step 5.

6. **Intake** (rows I01, I02). Owner rule of 3 Dec 2026 (Q110 D16): keep at least 2 × active planners and at most 20 pickable `stage:plan` issues. When below, add `stage:plan` to at most 5 issues per pass, oldest first, that have no stage, no `wait:owner`, every `Depends on` issue closed, and are not `epic`, `kind:decision`, `kind:tracking`, or release or publish work. Close epics whose sub-issues (or checklist items) are all closed (row I31).
7. **Follow-ups and missed escalations.** A deferred or follow-up item promised only in a comment becomes its own issue (section "Follow-up work" of `docs/process.md`), with a scope label, as a sub-issue of its epic, and with a link back. A missed round-5 escalation is row I32. A decision that no lint rule, CI check or process rule enforces gets its issue (a lint or CI issue as a sub-issue of #872, or a process issue), filed without owner review and linked from the decision issue ([owner decision DL-219](https://github.com/better-effect/effect/issues/1129)).
8. **Owner queue #730** (a `kind:tracking` view, never the source). Rebuild it from `gh issue list -R $R --state open --label wait:owner --limit 500`: one checklist line per issue, with link, the one-sentence reason from its newest `QUESTION`, `NEEDS-HUMAN` or `READY FOR OWNER MERGE` comment, and the work it blocks. `READY FOR OWNER: #<pr> …` lines go at the top, only for issues whose newest marker is `READY FOR OWNER MERGE`; an issue in `stage:merge` with a newer `QUESTION` is listed as a question. No duplicate lines. If no stage has pickable work and intake finds nothing, add one line `TEAM IDLE <UTC>: <n> questions waiting`, once per idle period.
9. **Pass note** on the supervisor log #731 (`kind:tracking`), at most 12 lines:
   - UTC time;
   - open PRs: one line per PR when there are 6 or fewer, otherwise one line per mover (`code review: #a, #b · owner: #c …`);
   - stage counts (pickable / total per `stage:*`, and `wait:owner`);
   - worker states (alive, waiting, idle since, stuck, dead, retired duplicates) and what you did;
   - claims freed, issues taken in, new owner items, recommendations.

## Done

Every open PR has a named mover, no expired lease is left, intake is within the cap, #730 matches the `wait:owner` list, #731 has this pass's note.

## Handoff

End the pass with:
`PASS <UTC> open-prs=<n> woke=<n> restarted=<n> flexed=<n> freed=<n> intake=<n> wait-owner=<n> new-questions=<n>`
