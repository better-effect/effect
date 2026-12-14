# Before every push

the local preflight from `ai-sdlc/common-knowledge/gates/gates.md`: the affected projects and the repository gates, as PR CI runs them. Do not push a branch that fails it. At RED, the new cases fail on the stubs by design: the preflight passes when only the expected failures of the hand-off fail. RED also runs the checks of `ai-sdlc/responsibilities/red/prove-the-tests-fail.md`. A RED run on #352 ran only some gates and did not know which ones RED owes (13 Dec). The pre-push hook runs lint and typecheck of the affected projects. Tests run in CI. Never commit or push with `--no-verify` or `HUSKY=0`, and never use <action>vcs:commit-without-hooks</action>. Never change `core.hooksPath` or delete a hook file. A failing hook is a failing gate: fix its cause.

<setup>

- `ai-sdlc/setup/vcs.md`

</setup>
