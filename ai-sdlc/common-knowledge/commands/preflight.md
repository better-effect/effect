# The preflight commands

- The list of gates is in `ai-sdlc/common-knowledge/gates/gates.md`.
- The stub check: <action>build:no-stubs-check</action>.
- Before a RED push, the runner runs the affected and repository gates, then check RED scope against the RED head and the approved `red-files` block.

<setup>

- `ai-sdlc/repository/setup/build.md`

</setup>
