# The clean-room check

- <action>build:clean-room-check</action>. It must print "0 shared lines".
- The check needs the upstream copy. A worktree has no such copy, so the check skips and passes without a check.
- A skip is not a pass. In a worktree, run <action>build:clean-room-check-in-a-worktree</action>, with the upstream copy of the main clone.
- When the main clone has no upstream copy: fetch it with <action>vcs:fetch-clean-room-reference</action>.
- The allow list: `tools/scripts/clean-room-allow.json`.
- The reason of an allow entry: `generic TS-API idiom; #<issue>`, `generic JS idiom; #<issue>` or `generic TS idiom; #<issue>`.
- In the repository gates, clean-room must print "0 shared lines". In a worktree, the clean-room target finds no upstream copy: it prints `warning: upstream not found` and exits 0. That is no pass. Run <action>build:clean-room-check-in-a-worktree</action> with the upstream copy of the main clone (<action>vcs:main-clone-root</action> prints its root).
- `ai-plans/upstream/effect-src` (the clean-room reference, read by the clean-room tool) is upstream code and is never committed. Every machine and CI fetch it at the pinned commit: <action>vcs:fetch-clean-room-reference</action>. Do not fetch it in a worktree: the check reads the copy of the main clone. Fetch it there once when it is missing.

<setup>

- `ai-sdlc/setup/build.md`
- `ai-sdlc/setup/vcs.md`

</setup>
