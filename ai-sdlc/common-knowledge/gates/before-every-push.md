# Before every push

Before every push, the runner runs the local preflight from `ai-sdlc/common-knowledge/gates/gates.md`: the affected projects and the repository gates, as PR CI runs them. It does not push a branch that fails it. A worker runs the same preflight in its worktree before it asks for the push. At RED, the new cases fail on the stubs by design: the preflight passes when only the expected failures of the hand-off fail. RED also runs the checks of `ai-sdlc/responsibilities/red/prove-the-tests-fail.md`. The pre-push hook runs lint and typecheck of the affected projects. Tests run in CI. Never commit or push with `--no-verify` or `HUSKY=0`, and never use <action>vcs:commit-without-hooks</action>. Never change `core.hooksPath` or delete a hook file. A failing hook is a failing gate: fix its cause.

<setup>

- `ai-sdlc/setup/vcs.md`

</setup>
