# Setup: the pick tool

- The pick tool is the package `packages/tools/pick`. It reads the labels, the claims and the markers in the tracker.
- It applies the rules of what you may work, what is pickable and the pick order. You do not apply them again.
- One exception: the tool reads only the first issue on a "Depends on" line (#3017). Before you claim a line, read the "Depends on" line of its issue. When it names an open issue, take the next line.

<actions>

- `next`: `env -u FORCE_COLOR -u GH_FORCE_TTY NX_DAEMON=false pnpm nx run tools-pick:run --output-style=static --args="--worker <agent id> --model <model id>"` It prints at most 5 lines, best first: `#<n> <state> <priority> <pr> <title>`. One line says when no item is free. The `env -u` part keeps the output of `gh` on one line for each item. `NX_DAEMON=false` stops a stale Nx daemon of a removed worktree from failing the run. To take only some states, add `--states <state>,<state>`. The states are `plan`, `plan-review`, `red`, `red-review`, `green`, `code-review` and `merge`.

</actions>
