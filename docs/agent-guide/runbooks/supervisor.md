# Runbook: Supervisor

The supervisor keeps the team moving. It routes, wakes, restarts, takes issues in and frees expired claims. It never writes code, reviews, merges, or answers an owner question.

## Trigger

A T3 scheduled task, one pass every 5 minutes. Each pass is a fresh session: read the state from GitHub and T3, act, write the pass note, end. Nothing carries over between passes except what GitHub holds.

## Pick and claim

Nothing to claim. The schedule runs one pass at a time.

## Steps

Start: `git fetch origin && git checkout --detach origin/main`. Work in `better-effect/effect`, and for PRs also in `better-effect/website` and `better-effect/benchmarks` (their code runs in the T3 projects "website" and "benchmarks"; issues and plans stay here).

1. **Open PRs first** (owner, 3 Dec 2026; row P08). For every open PR in the three repositories, name its mover from its issue's row: the activity of the stage, or the owner when the issue has `wait:owner`. Name what it waits on (author fix, verdict, CI, conflict, owner merge, owner decision). If nobody is moving it, wake the mover now: the author (RED or GREEN) for fixes and conflicts, a reviewer of the other vendor, in a fresh session, for a missing verdict. Reviews of open PRs come before plan reviews; GREEN fixes on open PRs come before new GREEN work.
   - A new commit after an approval: row I23 (only the supervisor does this).
   - A PR without a staged issue: row I30. Never review or merge it yourself.
2. **Liveness** (rows W04–W08). `t3_thread_list` in this project, then `t3_thread_read` where needed. Skip subagent threads and owner-desk threads (report their results instead).
   - Wake a worker (`t3_thread_send`, `freshContext`) only when its stage has pickable work: "fetch origin/main, detach, re-read your runbook, take the next item; else run the idle loop".
   - Restart dead and stuck workers with `freshContext` and their brief. Launch workers with `runtimeMode: full-access`. Inside T3 use `delegate_task` (`isolation: "worktree"` for RED and GREEN); from outside use `t3_thread_launch` (read its schema first).
   - Brief: `You are worker <login>/<machine>/<activity>-<slot>, model <model id>. Activity: <activity>. Read AGENTS.md and docs/agent-guide/runbooks/<activity>.md in better-effect/effect and run passes until you print IDLE.`
   - Duplicate worker ids: row W08.
3. **FLEX** (owner, 3 Dec 2026). If `stage:plan` has more pickable issues than running planners, wake idle Claude authors whose own stage has nothing pickable (RED, GREEN) as extra planners: "act as an extra planner: run `planning.md` until your own stage has pickable work; check your own stage first on every pass". Idle Codex reviewers may take any review stage. Reviews always stay with the other vendor.
4. **Staff and models.** Start from the table in `docs/process.md`, section "The team". Replace a model that does not answer (`orchestrator_capabilities` inside T3). Each author/reviewer pair keeps two vendors; if none can, leave that review stage unstaffed and say so in the log. Target 2 RED, 2 GREEN, 1 of each other activity. Start a session only when its stage has pickable work and fewer than the target run. GREEN sessions people run in VS Code count from their `CLAIM` comments. If a stage holds more than 5 pickable issues for three passes in a row, recommend one more session in the log.
5. **Expired claims** (rows I26, I27). `gh api repos/$R/git/matching-refs/heads/claim/ --jq '.[].ref'`. For each, read the newest `CLAIM` of that stage; if `lease-until` is past, free it.
   - **Merge lock** `claim/merge-0` points at the head sha of the PR that holds it (`gh api repos/$R/commits/<sha>/pulls --jq '.[].number'`). If that issue has `wait:owner`, the owner holds the lock: never delete it, report it. Otherwise delete it only when the holder's `CLAIM stage=code-review` lease is past and its thread is dead, or stuck and interrupted; release `claim/code-review-<n>` with it and post `RELEASED stage=merge-lock worker=<id> reason=lease-expired`. If the PR merged meanwhile, check the landed commit's parent as in `code-review.md`, "Handoff", step 5.
6. **Intake** (rows I01, I02). Owner rule of 3 Dec 2026 (Q110 D16): keep at least 2 × active planners and at most 20 pickable `stage:plan` issues. When below, add `stage:plan` to at most 5 issues per pass, from any wave, lowest wave first, then oldest, that have no stage, no `wait:owner`, every `Depends on` issue closed, and are not `epic`, `kind:decision`, `kind:tracking`, or release or publish work. Close epics whose task list is all closed (row I31).
7. **Follow-ups.** A deferred or follow-up item promised only in a comment becomes its own issue (section "Follow-up work" of `docs/process.md`): file it with wave, scope and epic labels and a link back. A review past round 5 without `wait:owner` gets the `NEEDS-HUMAN` of row I12 from you.
8. **Owner queue #730** (a `kind:tracking` view, never the source). Rebuild it from `gh issue list -R $R --label wait:owner` and the `wait:owner` issues of `stage:merge`: one checklist line per item, with link, one-sentence question or `READY FOR OWNER: #<pr> …` for an owner merge (those at the top), and the work it blocks. No duplicate lines. If no stage has pickable work and intake finds nothing, add one line `TEAM IDLE <UTC>: <n> questions waiting`, once per idle period.
9. **Pass note** on the supervisor log #731 (`kind:tracking`), at most 12 lines: UTC time, one line per open PR (mover and what it waits on), threads woken, restarted, flexed, claims freed, issues taken in, new owner items, recommendations.

## Done

Every open PR has a named mover, no expired lease is left, intake is within the cap, #730 matches the `wait:owner` list, #731 has this pass's note.

## Handoff

End the pass with:
`PASS <UTC> open-prs=<n> woke=<n> restarted=<n> flexed=<n> freed=<n> intake=<n> wait-owner=<n> new-questions=<n>`
