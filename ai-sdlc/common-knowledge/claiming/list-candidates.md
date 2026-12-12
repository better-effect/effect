# List your candidates

- First look for a live claim of your own: <action>tracker:list-claims</action>, then the newest claim marker of each. When you hold one, continue that item and pick nothing.
- Run <action>pick:next</action> with your agent id and your model. When the prompt names activities, add their states.
- For each candidate line, read every issue named on its "Depends on" line before claiming it: <action>tracker:read-issue</action>. The tool reads only the first issue on that line, so read every other issue too. When any dependency is open, take the next line and repeat this check.
- Claim the issue in the state that the line names.
- When the claim is refused, take the next line.
- A line that ends with `(free claim ref: delete it, then claim)` has an old claim ref. Delete the ref, then claim.
- When the tool prints that no item is free, or every claim is refused, there is no item.
- Do not list issues by hand. Do not wait for an agent or a person to give you an item.

<setup>

- `ai-sdlc/setup/pick.md`
- `ai-sdlc/setup/tracker.md`

</setup>
