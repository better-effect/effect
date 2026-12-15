# Runs and slots

## Slot and run

- A slot is one worker of the team. Its agent id is the id in its brief. A slot lives as long as its scheduled task.
- A run is one execution of a slot. It starts when the scheduled task fires or the prompt arrives, and it ends at its outcome. Two runs of one slot are two runs, also when they share the agent id, the thread or the session.
- Each run makes its own run id at its start: `<agent id>@<UTC start time as YYYYMMDDTHHMMSSZ>`, for example `worker-10@20261214T104201Z`. Write it to the file `run-id` in the scratchpad directory of your session: one line, the run id. `run-id` is a file, not a folder. Other files of the run, for example the body of a beat or of a marker, go beside it in the scratchpad directory. When the session tool names no scratchpad directory, use the folder that <action>vcs:scratchpad-dir</action> prints (#391). To find your run id later, read that file; do not search for other names (#1156, #3135). A run never takes the run id of another run, also not from the history of a kept session. A summary of the context, made when the conversation grows long, is no new start: the run goes on with the run id in the scratchpad file. When that file is lost, take the start time that the summary names, and name that choice in the trace note (#1538).
- The run id goes into each `claim`, `released` and `trace` marker of the run, as the field `run=`.
- The claim belongs to the run, not to the slot. Your run holds a claim only when the newest `claim` or `released` marker of the item is a `claim` marker with your run id. Skip a stray `released` marker, as `ai-sdlc/common-knowledge/claiming/claim-holder-and-claim-refs.md` says.
- A beat edits only the claim comment with your run id. Never beat, release or finish a claim with another run id, also when it has your agent id.
- A receipt is a `released` or a `trace` marker with a run id. It proves a step of that run only. A receipt of another run, also an earlier run of your slot, does not finish your run.

## One item for each run

- A run works one item. When the item reaches its outcome, the run ends. It takes no second item, also when another line of the pick list is free. The next run of the slot takes the next item.
- A rejected candidate is no item. It does not use up the run: take the next line of the pick list. A rejected candidate is a pick line that a check before the claim skips, a refused claim create, a claim that the stage check after the create gives back, and a claim that you release with the reason `stopped` before you did any work on the item.
- Your prompt can forbid a command that a step needs, for example the tests. A pick line whose next step needs that command is a rejected candidate: skip it before the claim. When you find it after the claim, release with the reason `stopped`, and name the forbidden command in the trace note. The cause is in your run, not outside the item, so the outcome is never `blocked` (#2235, #1158).

## The outcomes

Each run ends with exactly one outcome. The outcome sets the lease, the worktree and the end of the run. To post the trace note, follow the file write-the-trace-note.md in responsibilities/work (#1158).

- `completed`: your step closed the issue, or the item needs no more work by any worker. Release with the reason `done`. Remove the worktree. Post the trace note. Report usage.
- `handed-off`: you posted a ready marker, a verdict, a `DISPUTE` or a `MERGE WITHDRAWN` marker, or the next step waits on a person or a merge. Release with the reason `handoff` or `waiting`. A wait for a review always releases: never keep a claim to wait. Remove the worktree. Post the trace note. Report usage.
- `blocked`: a cause outside the item stops its next step. Release with the reason `blocked` and record the cause, as the release step says. Remove the worktree when it is clean. Post the trace note. Report usage.
- `paused`: the next step is still yours, and the run ends before that step is done, for example when the session tool ends the turn. Keep the claim and its lease. Do one last beat: it is the checkpoint, with the step that the next run starts at and your last pushed commit. Commit your work in the worktree with the hooks when the commit passes them. Keep the worktree: the next run of your slot continues in it. Post the trace note with `outcome=paused`. It is the receipt that hands the claim to the next run of your slot. Report usage.
- `failed`: the run cannot do its step, for example a tool error with no retry left, and the cause is in the run, not outside the item. Release with the reason `stopped`, so that the next step is free for any worker. Keep the worktree, also when it holds uncommitted edits: it stays for a person or a later run to recover. Post the trace note with the cause. Report usage. A run that cannot write any more, for example a crashed session, posts nothing: its lease ends, and a later run takes the claim over as an expired claim.
- `ownership-lost`: the newest `claim` or `released` marker of the item is not your claim. A stray `released` marker does not count. Stop at once. Push nothing, post no ready marker, no verdict and no `released` marker, and delete no claim ref, except your own ref when the newest claim is in another state. Remove the worktree only when it is clean; your local commits stay on the local branch. Post the trace note. Report usage.
- `idle`: the run holds no item. The pick list has no free line, every claim was refused, or the only line is a live claim of another run of your slot. Post no claim, make no worktree and post no trace note. End the run.

## The lease of another run of your slot

- A pick line that ends with `(your claim: continue at its step)` names a claim with your agent id. Read the `run=` field of its claim marker.
- Its run id is your run id: the claim is yours. Go on at its step.
- Another run id, and a `trace` marker with that run id and `outcome=paused` is on the item: that run ended and gave the claim to your slot. Post your own new `claim` marker with your run id and the step of the old marker. Keep the claim ref: it has the same name. Do not edit the old claim comment. Take over its worktree as the worktree section below says.
- Another run id, and a `trace` or `released` marker with that run id and any other outcome is on the item: that claim ended. Treat the line as any other line of the pick list.
- Another run id, no such receipt, and the lease is in the future: that run is live. Do not beat it and do not take it over. The outcome of your run is `idle`.
- Another run id, no such receipt, and the lease is in the past: take the claim over as any expired claim.
- A claim marker with no `run=` field comes from before run ids. No receipt can name its run, so only its lease decides: live means `idle`, past means an expired claim.
- One exception lets a claim go before its lease ends: a run that beats for two hours with no new commit and no new comment on the item is stuck (`ai-sdlc/common-knowledge/healing/signs.md`). Only the heal process stops it.

## The worktree of a run

- When a run makes a worktree, it marks it at once with its run id: <action>vcs:mark-worktree-run</action>. The mark lives in the admin folder of the worktree, not in the tree, so a branch never holds it.
- A worktree belongs to the run whose id <action>vcs:read-worktree-run</action> prints. A run removes, commits in or pushes from only its own worktree.
- A run that continues a paused claim of its slot reads the mark of the old worktree. The old worktree is a path from <action>vcs:list-worktrees</action> whose folder name is `<state>-<n>` or `<state>-<n>-<k>`, with the number of the issue. When it prints the run id of the paused run, and no process works in the worktree (<action>vcs:list-worktree-processes</action>), mark it with your run id and continue in it. Otherwise make your own worktree with the suffix `-2`.
- An old worktree with no mark (<action>vcs:read-worktree-run</action> prints nothing) was made before the marks, or by a run that skipped the mark. Continue in it only when all three are true: the trace note of the paused run names its path, its HEAD is the commit that the checkpoint or the trace names, and no process works in it. Then mark it with your run id. Otherwise make your own worktree with the suffix `-2`. A run on #358 had to guess this (14 Dec).
- A worktree with a process that this run did not start is not removed, also when the outcome removes it. Compare the start time of the process (<action>vcs:read-process-start</action>) with the start of your run. A daemon of the build tool is no process of a run. A start after the start of your run does not make the process yours: it is yours only when its command is one that this run started, for example a gate or a shell of this run. End such a process, then list the processes again. Remove the worktree only when the list shows no process, or only a daemon of the build tool. A process that you cannot name as yours keeps the worktree. Name the worktree and the process in the trace note (#1538).
- A dirty worktree is never removed by the finish. It stays for recovery.

## Finish once

- The finish of a run is a list of steps in a fixed order. Each step reads its receipt first and skips when the receipt exists. So a second finish of the same run, for example after a crash or a retry, does each step at most once.

1. Read the newest `claim` or `released` marker of the item, and skip a stray `released` marker. When it is not your claim and you posted no `released` marker with your run id, the outcome is `ownership-lost`.
2. Run <action>telemetry:self-check</action> in your worktree first, as the line after this list says: the check comes before the release, never after it (#3165). Then release, when the outcome releases. Skip when a `released` marker with your run id is on the item.
3. Remove the worktree, when the outcome removes it. Skip when <action>vcs:list-worktrees</action> does not list its path. Skip when <action>vcs:read-worktree-run</action> prints another run id: a worktree at that path is then a new worktree of another run. When it prints nothing, the mark is lost. The worktree is yours only when your scratch file or your trace note records that your run made it at that path. Then mark it with <action>vcs:mark-worktree-run</action> and remove it. Otherwise skip the removal and name the path in your trace note (#3165). Skip as the worktree section above says for a process or uncommitted edits.
4. Post the trace note with your run id and the outcome. Skip when a `trace` marker with your run id is on the item. The trace note is the last receipt: it proves that steps 2 and 3 are done.
5. Report usage once, and end the run. Return no second time.

- Before step 2, run <action>telemetry:self-check</action> in your worktree: after step 1, and before you release or remove any worktree. A scratch worktree is not your worktree: its throwaway edits are never `clean`. A run that made no worktree, for example a plan edit on the tracker only, or whose only worktree was a scratch worktree, has nothing to check: skip the self-check and write `self-check: no worktree` in the trace note (#2235). Never run it in the main clone: there it checks the main clone and prints `clean` for any run. A plan review on #402 removed its scratch worktree first and ran the check in the main clone (14 Dec). An outcome that releases with the reason `done` or `handoff` needs `clean`: commit and push your work first. For each other outcome, name in the trace note the files that are not committed and the commits that are not pushed, each with the reason that it stays, or a group of them under one stated reason.
- A crash between step 3 and step 4 leaves the worktree removed and no trace note. The second finish skips the release, skips the removal because the path is not listed or holds another run id, and posts the trace note once.

<setup>

- `ai-sdlc/setup/vcs.md`
- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/telemetry.md`

</setup>
