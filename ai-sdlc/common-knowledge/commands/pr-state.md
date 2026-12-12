# The state of a PR

- The merge state: <action>tracker:pr-merge-state</action>. `DIRTY` means a conflict with `main`.
- Update a branch that is behind: <action>tracker:update-branch</action>. Never on a branch with conflicts.
- Compare moved code: <action>vcs:diff-moved</action>.
- Count without whitespace: <action>vcs:diff-without-whitespace</action>.

<setup>

- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
