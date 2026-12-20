# Before every push

The runner runs the gates before every push and sends each failure back as a follow-up. The runner pushes after its gates, with the local pre-push hook switched off: its gates replace the hook. A worker never pushes. Tests also run in CI. Never commit or push with `--no-verify` or `HUSKY=0`, and never use <action>vcs:commit-without-hooks</action>. Never change `core.hooksPath` or delete a hook file. A failing gate is a follow-up: fix its cause.

<setup>

- `ai-sdlc/setup/vcs.md`

</setup>
