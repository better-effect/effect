# Runs and slots

## Slot and run

- A slot is one worker of the team on one machine. Its agent id is `<login>/<machine>/<slot>`. A slot lives as long as the runner of its machine runs.
- A run is one item of one slot. It starts when the runner makes its run id, and it ends at its outcome. Two runs of one slot are two runs, also when they share the agent id and the session.
- The runner makes the run id: `<agent id>@<UTC start time as YYYYMMDDTHHMMSSZ>`, for example `<agent id>@20260101T090000Z`. It makes the run folder of the run with <action>vcs:scratchpad-dir</action> and writes the run id into it. A session never makes a run id.
- The run id goes into each `claim`, `released` and `trace` marker of the run, as the field `run=`.
- The claim belongs to the run, not to the slot. A run holds a claim only when the newest `claim` or `released` marker of the item is a `claim` marker with its run id. Skip a stray `released` marker, as `ai-sdlc/common-knowledge/claiming/claim-holder-and-claim-refs.md` says.
- A beat edits only the claim comment with the run id of the run. Never beat, release or finish a claim with another run id, also when it has the same agent id.
- A receipt is a `released` or a `trace` marker with a run id. It proves a step of that run only. A receipt of another run, also an earlier run of the same slot, does not finish a run.

## One item for each run

- A run works one item. When the item reaches its outcome, the run ends. The next run of the slot takes the next item, after the runner cleared the session.
- A rejected candidate is no item. It does not use up a run: the runner takes the next line of the pick list. A rejected candidate is a pick line that a check before the claim skips, a refused claim create, and a claim that the stage check after the create gives back.

## The outcomes

Each run ends with exactly one outcome. The outcome sets the release, the worktree and the end of the run. The session names the outcome in its result file. The runner sets `ownership-lost` and `idle` itself, and `failed` for a cause that it finds.

- `completed`: the step closed the issue, or the item needs no more work by any worker. Release with the reason `done`. Remove the worktree. Post the trace note.
- `handed-off`: the run posted a ready marker, a verdict, a `DISPUTE` or a `MERGE WITHDRAWN` marker, or the next step waits on a person, a merge or a check that still runs. Release with the reason `handoff` or `waiting`. A wait for a review always releases: never keep a claim to wait. Remove the worktree. Post the trace note.
- `blocked`: a cause outside the item stops its next step. Release with the reason `blocked`, after the effects that record the cause. Remove the worktree when it is clean. Post the trace note.
- `paused`: the next step is still the slot's, and the turn ended before that step is done. Keep the claim and its lease. Do one last beat: it is the checkpoint, with the step and the last pushed commit. Keep the worktree. Post the trace note with `outcome=paused`. Then continue the item in a new run of the same slot, at most <fact>limits:paused-rounds</fact> times. After that the outcome is `failed`.
- `failed`: the run cannot do its step, and the cause is in the run, not outside the item. Release with the reason `stopped`, so that the next step is free for any worker. Keep the worktree, also when it holds uncommitted edits. Post the trace note with the cause. A runner that cannot write any more posts nothing: its lease ends, and a later run takes the claim over as an expired claim.
- `ownership-lost`: the newest `claim` or `released` marker of the item is not the claim of the run. A stray `released` marker does not count. Stop at once. Push nothing, post no ready marker, no verdict and no `released` marker, and delete no claim ref, except the own ref when the newest claim is in another state. Remove the worktree only when it is clean; the local commits stay on the local branch. Post the trace note.
- `idle`: the slot holds no item. The pick list has no free line, every claim was refused, or the only line is a live claim of another run of the slot. Post no claim, make no worktree and post no trace note.

## The lease of another run of a slot

- A pick line that ends with `(your claim: continue at its step)` names a claim with the agent id of the slot. Read the `run=` field of its claim marker.
- Its run id is the run id of the run: the claim is the run's. Go on at its step.
- Another run id, and a `trace` marker with that run id and `outcome=paused` is on the item: that run ended and gave the claim to the slot. Post a new `claim` marker with the new run id and the step of the old marker. Keep the claim ref: it has the same name. Do not edit the old claim comment. Take over its worktree as the worktree section below says.
- Another run id, and a `trace` or `released` marker with that run id and any other outcome is on the item: that claim ended. Treat the line as any other line of the pick list.
- Another run id, no such receipt, and the lease is in the future: that run is live. Do not beat it and do not take it over. The slot is `idle`.
- Another run id, no such receipt, and the lease is in the past: take the claim over as any expired claim.
- A claim marker with no `run=` field comes from before run ids. No receipt can name its run, so only its lease decides: live means `idle`, past means an expired claim.
- One exception lets a claim go before its lease ends: a run that beats for two hours with no new commit and no new comment on the item is stuck (`ai-sdlc/common-knowledge/healing/signs.md`). Only the heal process or the runner of its machine stops it.

## The worktree of a run

- When a run makes a worktree, the runner marks it at once with the run id: <action>vcs:mark-worktree-run</action>. The mark lives in the admin folder of the worktree, not in the tree, so a branch never holds it.
- A worktree belongs to the run whose id <action>vcs:read-worktree-run</action> prints. A run removes, commits in or pushes from only its own worktree.
- A run that continues a paused claim of its slot reads the mark of the old worktree. The old worktree is a path from <action>vcs:list-worktrees</action> whose folder name is `<state>-<n>` or `<state>-<n>-<k>`, with the number of the issue. When it prints the run id of the paused run, and no process works in the worktree (<action>vcs:list-worktree-processes</action>), mark it with the new run id and continue in it. Otherwise make a new worktree with the suffix `-2`.
- An old worktree with no mark was made before the marks. Continue in it only when all three are true: the trace note of the paused run names its path, its HEAD is the commit that the checkpoint or the trace names, and no process works in it. Then mark it. Otherwise make a new worktree with the suffix `-2`.
- A worktree with a process that the run did not start is not removed, also when the outcome removes it. A daemon of the build tool is no process of a run. A process is the run's only when its command is one that the run started, for example a gate of the run. End such a process, then list the processes again (<action>vcs:read-process-start</action> gives the start of each). Remove the worktree only when the list shows no process, or only a daemon of the build tool. Name the worktree and the process in the trace note.
- A dirty worktree is never removed by the finish. It stays for recovery.

## Finish once

- The finish of a run is a list of steps in a fixed order. Each step reads its receipt first and skips when the receipt exists. So a second finish of the same run, for example after a crash of the runner, does each step at most once.

1. Read the newest `claim` or `released` marker of the item, and skip a stray `released` marker. When it is not the claim of the run and no `released` marker with the run id exists, the outcome is `ownership-lost`.
2. Run <action>telemetry:self-check</action> in the worktree of the run first, as the line after this list says: the check comes before the release, never after it. Then release, when the outcome releases. Skip when a `released` marker with the run id is on the item.
3. Remove the worktree, when the outcome removes it. Skip when <action>vcs:list-worktrees</action> does not list its path. Skip when <action>vcs:read-worktree-run</action> prints another run id. When it prints nothing, the worktree is the run's only when the state of the runner records that the run made it at that path. Skip as the worktree section above says for a process or uncommitted edits.
4. Post the trace note with the run id and the outcome. Skip when a `trace` marker with the run id is on the item. The trace note is the last receipt: it proves that steps 2 and 3 are done.
5. Clear the session, and free the slot.

- The self-check runs in the worktree of the run, before the release and before a removal. A scratch worktree is no worktree of the run: its throwaway edits are never `clean`. A run with no worktree, or with only a scratch worktree, skips the self-check, and the trace note says `self-check: no worktree`. Never run it in the main clone. The reasons `done` and `handoff` need `clean`: the session commits and the runner pushes first. For each other outcome, the trace note names the files that are not committed and the commits that are not pushed.
- A crash between step 3 and step 4 leaves the worktree removed and no trace note. The second finish skips the release, skips the removal because the path is not listed or holds another run id, and posts the trace note once.

<setup>

- `ai-sdlc/setup/vcs.md`
- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/repository/setup/telemetry.md`

</setup>
