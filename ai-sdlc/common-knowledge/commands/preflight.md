# The preflight commands

- The local preflight: <action>build:preflight</action>. The director runs it. A worker model reads its log in `inputs/gate-logs/` and does not run it. The list of gates is in `ai-sdlc/common-knowledge/gates/gates.md`.
- The stub check: <action>build:no-stubs-check</action>.

<setup>

- `ai-sdlc/repository/setup/build.md`

</setup>
