# Check generator output

<when>

- The PR body names a generator.

</when>

<do>

- Read the check of that generator on the head in `inputs/gate-logs/` and in `inputs/pr-checks.json`. The director ran the gates before the push.
- When no report holds that check, ask the director with a `run-target` request for the `build` target of the project that owns the generator. Read its log.
- Check that the generator changes nothing.

</do>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/checks.md`

</knowledge>
