# The clean-room check

- <action>build:clean-room-check</action>. It must print "0 shared lines".
- The check needs the upstream copy. A worktree has no such copy, so the check skips and passes without a check.
- A skip is not a pass. In a worktree, run <action>build:clean-room-check-in-a-worktree</action>, with the upstream copy of the main clone.
- When the main clone has no upstream copy: fetch it with <action>vcs:fetch-clean-room-reference</action>.
- The allow list: `tools/scripts/clean-room-allow.json`.
- The reason of an allow entry: `generic TS-API idiom; Q137 rule; #<issue>`, `generic JS idiom; Q137 rule; #<issue>` or `generic TS idiom; #<issue>`.

<setup>

- `ai-sdlc/setup/build.md`
- `ai-sdlc/setup/vcs.md`

</setup>
