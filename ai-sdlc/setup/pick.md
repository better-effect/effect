# Setup: the pick tool

- The pick tool is the package `packages/tools/pick`. It reads the labels, the GitHub dependencies, the claims and the markers in the tracker.
- It applies the rules of what you may work, what is pickable and the pick order. You do not apply them again.
- One exception: the tool reads the claim ref, not the claim markers (#3022). It can list an item, or print `free claim ref: delete it, then claim`, while a claim marker of another agent is live. Before you claim a line, read the newest claim or released marker of the item with <action>tracker:read-newest-claim-marker</action>. When it is a live claim of another agent, take the next line. Do not touch its ref.

<actions>

- `next`: `NX_DAEMON=false pnpm nx run tools-pick:run --output-style=static --args="--worker <agent id> --model <model id>"` It prints at most 5 lines, best first: `#<n> <state> <priority> <pr> <title>`. One line says when no item is free. `NX_DAEMON=false` stops a stale Nx daemon of a removed worktree from failing the run. The first run in a new worktree builds the tool and can take 11 minutes; later runs take 1 to 9 minutes. It prints nothing until it ends. Wait for its exit, do not pipe it through `tail`, and beat your claim during the run when you hold one. To take only some states, do not use the Nx form: Nx splits the comma, and the tool prints its usage line and fails. Run the tool with node: `node packages/tools/pick/src/main.ts --worker <agent id> --model <model id> --states <state>,<state>`. It needs the built kernel; run `next` once before in a new worktree. When the Nx form fails with `API rate limit exceeded for <IP>` while <action>tracker:read-rate-limit</action> shows requests left, the `gh` that Nx started ran without your token. Run the node form; it works without `--states` too. When the Nx form ends with no list, something killed it, often under load: it exits with 143 or 144, or the run ends with no exit line at all. Do not run it again: run the node form. The states are `plan`, `plan-review`, `red`, `red-review`, `green`, `code-review` and `merge`.

</actions>
