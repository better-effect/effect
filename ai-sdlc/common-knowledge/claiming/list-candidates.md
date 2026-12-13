# List your candidates

- Run <action>pick:next</action> with your agent id and your model. When the prompt names activities, add their states.
- A line that ends with `(your claim: continue at its step)` is a claim of your slot. An earlier run of your slot can still be alive and hold it. Before you continue, run <action>vcs:list-worktree-processes</action> with the worktree of the claim, and read the newest beat of the claim comment.
  - A process that this run did not start works in that worktree, or the newest beat is newer than the start of this run: the earlier run is alive. Do the step for a live run in `ai-sdlc/responsibilities/work/keep-your-claim-alive.md`.
  - Neither: the earlier run is dead. Continue that item at the step of the claim, and claim nothing.
  - When you are not sure, end the run as for a live run. The lease ends in at most <fact>limits:lease</fact>, and a later run takes the claim over.
- Otherwise take the first line. Claim its issue in the state that the line names.
- When the claim is refused, take the next line.
- The pick tool runs for minutes, so a line can be old. Before the claim, read the stage label of the issue and run <action>tracker:read-newest-claim-marker</action>. When the label is not the state that the line names, or the marker is a live claim of another worker, take the next line. Do not run the tool again for one old line.
- A line that ends with `(free claim ref: delete it, then claim)` has an old claim ref. Delete the ref, then claim. When the ref is already gone (another worker or the sweep deleted it), claim at once.
- When the tool prints that no item is free, or every claim is refused, there is no item.
- Do not list issues by hand. Do not wait for an agent or a person to give you an item.

<setup>

- `ai-sdlc/setup/pick.md`
- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
