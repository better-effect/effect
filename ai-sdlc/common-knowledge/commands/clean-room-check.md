# The clean-room check

- `build.clean-room-check`. It must print "0 shared lines".
- The check needs the upstream copy. A worktree has no such copy, so the check skips and passes without a check.
- A skip is not a pass. In a worktree, run `build.clean-room-check-in-a-worktree`, with the upstream copy of the main clone.
- When the main clone has no upstream copy: fetch it with `vcs.fetch-clean-room-reference`.
- The allow list: `tools/scripts/clean-room-allow.json`.
- The reason of an allow entry: `generic TS-API idiom; Q137 rule; #<issue>`, `generic JS idiom; Q137 rule; #<issue>` or `generic TS idiom; #<issue>`.

<setup>

- `ai-sdlc/setup/build.md`
- `ai-sdlc/setup/vcs.md`

</setup>
