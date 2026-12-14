# The trace note

- A trace note is one <fact>tracker.markers:trace</fact> marker on the item. Post it with <action>tracker:post-comment</action>.
- Its first line holds the agent id, the model, the number of places off the path, the tokens and the cost: `ai-sdlc/common-knowledge/usage.md`.
- Then one line `read:` with the paths in reading order. Drop the `ai-sdlc/` start of each path. Keep the rest of the path.
- Then one line for each place off the path: the kind, the file that you were in, and what was missing.
- The kinds are `guess`, `search` and `stop`.
- A guess: no file said what to do, and you chose. A search: you looked for a file that no file named. A stop: you could not go on.
- A note with no place off the path still lists the paths.
- This file and `ai-sdlc/common-knowledge/usage.md` are all that a trace note needs. The other files of this folder are for the polish run. Do not read the folder by a glob: a run on #2220 did it twice (14 Dec).

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
