# The preflight commands

- The list of gates is in `ai-sdlc/common-knowledge/gates/gates.md`.
- The stub check: <action>build:no-stubs-check</action>.
- The frozen-tests check: <action>build:frozen-tests-check</action>. Its commit of the tests is the `RED-SHA` line of the PR body. The issue body does not hold it.
- Before a RED push, run the affected and repository gates, then check RED scope against the RED head and the approved `red-files` block.
- Without a `RED-SHA`, use the commit that <action>vcs:merge-base</action> prints.

<setup>

- `ai-sdlc/repository/setup/build.md`
- `ai-sdlc/setup/vcs.md`

</setup>
