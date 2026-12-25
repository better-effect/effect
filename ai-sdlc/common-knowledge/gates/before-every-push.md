# Before every push

The runner runs the gates before every push and sends each failure back as a follow-up. The runner pushes after its gates, with the local pre-push hook switched off: its gates replace the hook. A worker never pushes. Tests also run in CI. Never commit or push with `--no-verify` or `HUSKY=0`, and never use <action>vcs:commit-without-hooks</action>. Never change `core.hooksPath` or delete a hook file. A failing gate is a follow-up: fix its cause.

A refusal by a commit hook is the result of a check. Fix each finding in a file that your scope allows. When the fix needs a file or a rule that the plan does not list, or the plan asks for what the hook refuses, it is a plan gap. A worker never writes the outcome `failed` for a refusal by a hook or a gate. The runner ends the run `failed` when the follow-ups are used up, or when the gate tool itself fails.

The PR size gate refuses the push when the PR is too large: the plan must split the work. It is a plan gap, and the follow-up of the gate names the plan gap hand-off.

<setup>

- `ai-sdlc/setup/vcs.md`

</setup>
