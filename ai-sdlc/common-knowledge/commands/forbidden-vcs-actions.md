# Forbidden version control actions

- <action>vcs:stash</action>, <action>vcs:reset</action>, <action>vcs:amend</action>, <action>vcs:stage-all</action>, a force push.
- `--no-verify`, `HUSKY=0`, <action>vcs:commit-without-hooks</action>.
- A change to `core.hooksPath`. The deletion of a hook file.

<setup>

- `ai-sdlc/setup/vcs.md`

</setup>
