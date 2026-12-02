# Runbook: Supervisor

The supervisor keeps the team running. It puts ready issues into the queue (step 3a), but it does not hand them to a worker, write code, review, or merge.

## Trigger

Started by the owner (see `docs/agent-guide/start-here.md`). Then one pass every 15 minutes, and whenever a session it started ends.

## Pick and claim

Nothing to claim. There is one supervisor. If the status issue shows a supervisor heartbeat younger than 30 minutes that is not yours, stop.

## Steps

1. **Read what is available.** Inside T3 call `orchestrator_capabilities`; from outside use `t3_thread_list` and the provider list the T3 MCP server returns. Note the providers and models that answer. Do not assume the table in `docs/process.md`.
2. **Assign models to activities.** Start from the default table in `docs/process.md`. Replace a model that is unavailable. Check the one hard rule: for each pair (Planning, Plan review), (RED, RED review), (GREEN, Code review) the two vendors differ. If no assignment satisfies it, leave that review stage unstaffed and say so in the status.
3. **Count.** For each `stage:*` label and each flag label (`blocked`, `red-dispute`, `needs-human`, `risk-path`) count the open issues, and count them per Conventional Commit type of the title (`feat`, `fix`, `test`, `docs`, `chore`, `refactor`).
   `gh issue list -R $R --state open --label "stage:green" --json number --jq length`

3a. **Intake.** Each pass, go through the open issues in roadmap phase order (`wave:P0`, then `wave:P1`, `wave:P2`, …; issues without a `wave:*` label last) and label `stage:plan` each one that meets all of these:

- it has no `stage:*` label;
- no issue on its "Depends on" line is open (only that field counts, not `Blocks` or `Related` on the same line);
- it has none of `blocked`, `blocked-by-decision`, `needs-human`.

Never label an epic (label `epic`), a tracking note with no pull request of its own, or the status issue: none of them is one concern closed by one PR. After a merge closes an issue, the next pass picks up the issues that depended on it.
`gh issue edit <n> -R $R --add-label stage:plan`

4. **Free stale claims.** List refs under `claim/` and the open `issue-<n>` branches without a merged PR. For each, read the newest `CLAIM` comment of that stage on the issue. If `lease-until` is in the past: delete the claim ref (never delete `issue-<n>`), post `RELEASED stage=<stage> worker=<id> reason=lease-expired`. If this is the second release for the same issue and stage, add `needs-human`.
   `gh api repos/$R/git/matching-refs/heads/claim/ --jq '.[].ref'`
   **Merge lock** (`claim/merge-0`, S-3 fallback in the code-review runbook): the ref points at the head sha of the PR that holds it. Find that PR (`gh api repos/$R/commits/<sha>/pulls --jq '.[].number'`) and its issue. If the PR has `risk-path`, the owner holds the lock: never delete it, report it in the status. Otherwise read the newest `CLAIM stage=code-review` comment on the issue. Delete the lock only when that lease is past and the holder's thread is dead, or stuck and already interrupted (step 4a), so it can no longer squash; release `claim/code-review-<n>` with it and post `RELEASED stage=merge-lock worker=<id> reason=lease-expired` on the issue. If the PR merged meanwhile, the holder died after step 5: check the landed commit's parent as in step 5 of that runbook.

4a. **Liveness** (owner decision Q47; table in `docs/process.md`, section "Worker loop and liveness"). Check every worker thread you started (`t3_thread_list`, then `t3_thread_read` for its state and last activity):

- **alive:** running, last activity 15 minutes ago or less. Leave it alone.
- **stuck:** running, last activity more than 15 minutes ago. Interrupt it (`t3_thread_interrupt`), restart it with `freshContext` and the brief of step 5, and free its claims whose lease has expired (step 4).
- **idle:** completed, and its last message has an `IDLE <activity> <worker id> since <UTC time>` line. Wake it with `freshContext` only when its stage has pickable work (step 5).
- **dead:** failed, interrupted, or completed without an `IDLE` line. Free its claims (delete the claim refs and post `RELEASED stage=<stage> worker=<id> reason=worker-dead`), then restart it with `freshContext`.

Never stop or archive an idle thread. Record the state of each worker in the status (step 7).

5. **Staff the stages.** Target: 2 RED, 2 GREEN, 1 of each other activity. Start a session for an activity only when its stage has pickable issues and fewer sessions than the target are running. Start each session with the assigned provider and model, in its own git worktree for RED and GREEN, and this brief, nothing more. If you run inside a T3 Code thread, use `delegate_task` (`isolation: "worktree"`). If you run outside T3 (VS Code, a terminal, the phone), use `t3_thread_launch`, which is what the T3 MCP server offers an outside driver; read its schema for the parameters before the first launch, then follow the thread with `t3_thread_wait` and `t3_thread_read`. Never use a tool you cannot see.
   `You are worker <login>/<machine>/<activity>-<slot>, model <model id>. Activity: <activity>. Read AGENTS.md and docs/agent-guide/runbooks/<activity>.md in better-effect/effect and run passes until you print IDLE.`
   GREEN sessions that people run in VS Code are not started by you; count them from their `CLAIM` comments.
   - Launch workers with `runtimeMode: full-access`, so their `gh` calls do not wait for an approval.
   - A re-review is always a fresh session: a new thread, or `t3_thread_send` with `freshContext`.
   - Wake an `IDLE` worker only when work was handed to its stage: by the stage before it, or sent back by its review. Wake it with `freshContext`; a woken worker resumes its loop.
   - You may run outside T3 and use T3 helper threads for GitHub reads and writes.

5a. **Owner merges.** `owner-merge` marks the PRs the AI team cannot merge on its own (for example `risk-path` PRs) that are ready to merge: approved, and checks green or failing only with known failures the owner accepted. The owner merges them by hand. A PR that agents may merge themselves never gets the label. List the open PRs labelled `owner-merge` (`gh pr list -R $R --state open --label owner-merge --json number,headRefOid`). For each, check that the head sha still has a `review/verdict` success. If a new commit landed after the approval, remove `owner-merge`, comment `OWNER MERGE WITHDRAWN: new commit <sha> after approval`, and move the issue back to `stage:code-review`. Report the PRs that keep the label to the owner in the status (step 7) every pass. A PR with `owner-merge` but without `risk-path` is a mis-handoff. Remove the label and comment `OWNER MERGE WITHDRAWN: not risk-path, code review merges it (AGENTS.md §5)`, and move the issue from `stage:merge` back to `stage:code-review`, so the reviewer's picker sees it. Its verdict still holds, so code review takes the "Merge only" path (code-review runbook, "Pick and claim"). Then wake a code reviewer for it, one whose vendor differs from the GREEN author's.

5b. **Orphan PRs.** List the open PRs (`gh pr list -R $R --state open --json number,title,body`). A PR that closes no issue, or whose issue has no `stage:*` label, has no worker to finish it. Create an issue with the PR title, link the PR, add `stage:code-review`, and add `Closes #<new issue>` to the PR body. If its issue already exists, add `stage:code-review`. Never review or merge the PR yourself.

6. **Watch for pile-ups.** If a stage has held more than 5 pickable issues for three passes in a row, recommend one more session for it in the status. Do not exceed the target yourself.
7. **Write the status.** Edit the body of the issue titled "Agent team status" (it exists, #534; find it by title): heartbeat time and your worker id, the model per activity, sessions running per activity, the liveness state of each worker (alive, idle since, stuck or dead, and what you did), the counts table from step 3, claims freed this pass, recommendations, the list of `blocked`, `red-dispute` and `needs-human` issues for the owner, and a section **"Ready for owner merge"** listing every `owner-merge` PR (number, title, approved head sha, since when), or "none".

## Done

The status issue is current, every issue that qualifies for intake carries `stage:plan`, no expired lease is left, every staffed review pair has two vendors.

## Handoff

None. After a restart, read the status issue first and continue from it. Stop when the owner closes the status issue or tells you to.
