# The trace note

- A trace note is one <fact>tracker.markers:trace</fact> marker on the item. The runner posts it with <action>tracker:post-comment</action>, from the `trace` part of the result file of the run. A worker session writes no trace note.
- Its first line holds the agent id, the model, the run id, the outcome of the run, the number of places off the path, the tokens and the cost (`ai-sdlc/common-knowledge/usage.md`), then the issue, the stage, the round, the harness, the times of the run and the class of a failure. The run id is in `ai-sdlc/common-knowledge/claiming/runs-and-slots.md`.
- A run posts one trace note. A run with the outcome `idle` posts none.
- Then one line `read:` with the paths in reading order. Drop the `ai-sdlc/` start of each path. Keep the rest of the path.
- After a summary of the context, the summary can lose the paths that you read before it. Write the paths that the summary names, in its order, then the paths that you read after it. This is the rule: write no `stop` line and no `guess` line for it.
- The runner writes the times of the run. A model writes none of them.
- Then one line `steps:` with each step of the claim and its seconds, in order.
- Then one line for each place off the path: the kind, the file that you were in, and what was missing.
- The kinds are `guess`, `search` and `stop`.
- A guess: no file said what to do, and you chose. A search: you looked for a file that no file named. A stop: you could not go on.
- A `retry` line records the attempts of one operation, as the failure classes say (`ai-sdlc/common-knowledge/failures/failure-classes.md`). It is no place off the path.
- A note with no place off the path still lists the paths.
- This file and `ai-sdlc/common-knowledge/usage.md` are all that a trace note needs. The other files of this folder are for the polish run. Do not read the folder by a glob.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
