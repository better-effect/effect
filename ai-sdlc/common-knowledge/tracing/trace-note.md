# The trace note

- A trace note is one <fact>tracker.markers:trace</fact> marker on the item. The runner posts it from the `trace` part of the result file of the run. A worker session writes no trace note.
- The `trace` part holds `read` and `offPath`. The runner writes the rest of the note: the first line with the tokens and the cost (`ai-sdlc/common-knowledge/usage.md`), the times of the run, the `steps:` line and the `retry` lines.
- `read`: the paths in reading order. Drop the `ai-sdlc/` start of each path. Keep the rest of the path.
- After a summary of the context, the summary can lose the paths that you read before it. Write the paths that the summary names, in its order, then the paths that you read after it. This is the rule: write no `stop` entry and no `guess` entry for it.
- `offPath`: one entry for each place off the path: the kind, the file that you were in, and what was missing.
- The kinds are `guess`, `search` and `stop`.
- A guess: no file said what to do, and you chose. A search: you looked for a file that no file named. A stop: you could not go on.
- A retry is no place off the path.
- A note with no place off the path still lists the paths.
- This file and `ai-sdlc/common-knowledge/usage.md` are all that a trace note needs. The other files of this folder are for the polish run. Do not read the folder by a glob.
