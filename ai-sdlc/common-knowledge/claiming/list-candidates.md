# List your candidates

- Run <action>pick:next</action> with your agent id and your model. When the prompt names activities, add their states.
- A line that ends with `(your claim: continue at its step)` is your own live claim. Continue that item and claim nothing.
- Otherwise take the first line. Claim its issue in the state that the line names.
- When the claim is refused, take the next line.
- The pick tool runs for minutes, so a line can be old. Before the claim, read the stage label of the issue. When it is not the state that the line names, or another worker claimed the issue since, take the next line. Do not run the tool again for one old line.
- A line that ends with `(free claim ref: delete it, then claim)` has an old claim ref. Delete the ref, then claim.
- When the tool prints that no item is free, or every claim is refused, there is no item.
- Do not list issues by hand. Do not wait for an agent or a person to give you an item.

<setup>

- `ai-sdlc/setup/pick.md`
- `ai-sdlc/setup/tracker.md`

</setup>
