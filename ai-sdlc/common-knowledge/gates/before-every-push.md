# Before every push

The runner runs the gates before every push and sends each failure back as a follow-up. The pre-push hook runs lint and typecheck of the affected projects. Tests run in CI. Never commit or push with `--no-verify` or `HUSKY=0`, and never use <action>vcs:commit-without-hooks</action>. Never change `core.hooksPath` or delete a hook file. A failing hook is a failing gate: fix its cause.

<setup>

- `ai-sdlc/setup/vcs.md`

</setup>
