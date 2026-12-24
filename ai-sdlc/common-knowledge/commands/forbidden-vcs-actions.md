# Forbidden version control actions

- <action>vcs:stash</action>, <action>vcs:reset</action>, <action>vcs:amend</action>, <action>vcs:stage-all</action>, a force push. To unstage one file, use <action>vcs:unstage</action>, not <action>vcs:reset</action> with a path. It also removes the intent-to-add entry of a new file.
- `--no-verify`, `HUSKY=0`, <action>vcs:commit-without-hooks</action>. A worker never pushes. The runner pushes after its gates, with the local hook switched off, as `ai-sdlc/common-knowledge/pipeline/system-change.md` says for the tests of a system change.
- A change to `core.hooksPath`. The deletion of a hook file.

<setup>

- `ai-sdlc/setup/vcs.md`

</setup>
