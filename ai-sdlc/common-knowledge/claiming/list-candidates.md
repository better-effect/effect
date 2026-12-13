# List your candidates

- Run <action>pick:next</action> with your agent id and your model. When the prompt names activities, add their states.
- A line that ends with `(your claim: continue at its step)` is a claim of your slot. An earlier run of your slot can still be alive and hold it. Before you continue, and before your first beat, run <action>vcs:list-worktree-processes</action> with each worktree of the issue, and read the newest beat of the claim comment. The claim comment names no worktree. The worktrees of the issue are the paths from <action>vcs:list-worktrees</action> whose folder name holds `-<n>` of the issue, for example `green-3059`, `green-3059-2` or `green-911-w17`. An earlier run can work in a second worktree. Such a line means you hold a claim, unless the claim ended (see below): take no other line of the list, also when the earlier run is alive and you end this run.
  - A process that this run did not start works in one of those worktrees, or the newest beat is less than <fact>limits:beat</fact> before the start of this run, or newer: the earlier run is alive. A live run can sit in one long command between two beats; a run of your slot beat its claim twice while that run was alive (13 Dec). A daemon of the build tool alone is no live run: it outlives the run that started it. Do the step for a live run in `ai-sdlc/responsibilities/work/keep-your-claim-alive.md`.
  - Neither: the earlier run is dead. Continue that item at the step of the claim, and claim nothing.
  - The claim ref of the issue is gone and the newest `claim` or `released` marker of the item is a `released` marker: the claim ended, also when another session with your agent id released it. It is no claim of yours. Take the next line.
  - When you are not sure, end the run as for a live run. The lease ends in at most <fact>limits:lease</fact>, and a later run takes the claim over.
- Otherwise take the first line. Claim its issue in the state that the line names.
- When the claim is refused, take the next line.
- The pick tool runs for minutes, so a line can be old. Before the claim, read the stage label of the issue and run <action>tracker:read-newest-claim-marker</action>. When the label is not the state that the line names, or the marker is a live claim of another worker, take the next line. A live claim with your agent id on a line without the `(your claim: continue at its step)` end is from another session with the same id: treat it as the claim of another worker. A `released` marker, or a claim marker with a lease in the past, is no live claim: claim the line, also when its claim ref is gone. Do not run the tool again for one old line. When every line is old or refused, run the tool once more. When that second list gives no line either, there is no item.
- The pick tool can list an issue with an open blocker that is no decision issue (#3155). Before the claim, run <action>tracker:list-dependencies</action> on the issue. When it prints an open issue without the label `kind:decision`, take the next line. In a review state, any open blocker skips the line (`ai-sdlc/common-knowledge/claiming/pickable.md`).
- A line in plan review, red review or code review: before the claim, read the newest author marker of the item (`PLAN READY`, `RED READY` or `GREEN READY`) and its worker and model. When you wrote it, or its model runs on your vendor, take the next line (`ai-sdlc/common-knowledge/claiming/what-you-may-work.md`). The pick tool can list such a line. When every line of the list is skipped for this reason, run the tool once more with `--states` set to your other states only, and take a line of that list. It is not an "old or refused" list.
- A line that ends with `(free claim ref: delete it, then claim)` has an old claim ref. Run <action>tracker:read-newest-claim-marker</action> immediately before the delete: a claim marker can come seconds after the pick tool read the ref. When it is a live claim of another worker, do not delete the ref and take the next line. Otherwise delete the ref, then claim. When the ref is already gone (another worker or the sweep deleted it), claim at once.
- When the tool prints that no item is free, or every claim is refused, there is no item.
- Do not list issues by hand. Do not wait for an agent or a person to give you an item.

<setup>

- `ai-sdlc/setup/pick.md`
- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
