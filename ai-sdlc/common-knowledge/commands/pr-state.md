# The state of a PR

- The merge state. In a worker run, read `mergeState` in `inputs/pr.json`. In a single-job session, use <action>tracker:pr-merge-state</action>. `DIRTY` means a conflict with `main`.
- Update a branch that is behind: add the effect `update-branch`. Never on a branch with conflicts.
- Compare moved code: <action>vcs:diff-moved</action>.
- Count without whitespace: <action>vcs:diff-without-whitespace</action>.

<setup>

- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
