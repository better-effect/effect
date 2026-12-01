# Runbook: Supervisor

The supervisor keeps the team running. It does not hand out issues, write code, review, or merge.

## Trigger

Started by the owner (see `docs/agent-guide/start-here.md`). Then one pass every 15 minutes, and whenever a session it started ends.

## Pick and claim

Nothing to claim. There is one supervisor. If the status issue shows a supervisor heartbeat younger than 30 minutes that is not yours, stop.

## Steps

1. **Read what is available.** In T3 Code call `orchestrator_capabilities` and note the providers and models that answer. Do not assume the table in `docs/process.md`.
2. **Assign models to activities.** Start from the default table in `docs/process.md`. Replace a model that is unavailable. Check the one hard rule: for each pair (Planning, Plan review), (RED, RED review), (GREEN, Code review) the two vendors differ. If no assignment satisfies it, leave that review stage unstaffed and say so in the status.
3. **Count.** For each `stage:*` label and each flag label (`blocked`, `red-dispute`, `needs-human`, `risk-path`) count the open issues, and count them per Conventional Commit type of the title (`feat`, `fix`, `test`, `docs`, `chore`, `refactor`).
   `gh issue list -R $R --state open --label "stage:green" --json number --jq length`
4. **Free stale claims.** List refs under `claim/` and the open `issue-<n>` branches without a merged PR. For each, read the newest `CLAIM` comment of that stage on the issue. If `lease-until` is in the past: delete the claim ref (never delete `issue-<n>`), post `RELEASED stage=<stage> worker=<id> reason=lease-expired`. If this is the second release for the same issue and stage, add `needs-human`.
   `gh api repos/$R/git/matching-refs/heads/claim/ --jq '.[].ref'`
5. **Staff the stages.** Target: 2 RED, 2 GREEN, 1 of each other activity. Start a session for an activity only when its stage has pickable issues and fewer sessions than the target are running. In T3 Code use `delegate_task` with the assigned provider and model, `isolation: "worktree"` for RED and GREEN, and this brief, nothing more:
   `You are worker <login>/<machine>/<activity>-<slot>, model <model id>. Activity: <activity>. Read AGENTS.md and docs/agent-guide/runbooks/<activity>.md in better-effect/effect and run passes until you print IDLE.`
   GREEN sessions that people run in VS Code are not started by you; count them from their `CLAIM` comments.
6. **Watch for pile-ups.** If a stage has held more than 5 pickable issues for three passes in a row, recommend one more session for it in the status. Do not exceed the target yourself.
7. **Write the status.** Edit the body of the pinned issue "Agent team status" (create it once, label `risk-path` is not needed): heartbeat time and your worker id, the model per activity, sessions running per activity, the counts table from step 3, claims freed this pass, recommendations, and the list of `blocked`, `red-dispute` and `needs-human` issues for the owner.

## Done

The status issue is current, no expired lease is left, every staffed review pair has two vendors.

## Handoff

None. After a restart, read the status issue first and continue from it. Stop when the owner closes the status issue or tells you to.
