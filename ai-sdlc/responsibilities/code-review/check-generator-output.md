# Check generator output

<when>

- The PR body names a generator, or the diff changes a generated file.

</when>

<do>

- Read the check of that generator on the head in `inputs/gate-logs/` and in `inputs/pr-checks.json`. The director ran the gates before the push.
- When no report holds that check, ask the director with a `run-tests` request for the spec that compares the generated file with the output of its generator. Search the specs for the path of the generated file to find it. When no spec does that, ask with a `run-target` request for the `build` target of the project that owns the generator. A project can have no `build` target: read its `project.json` first.
- Check that the generator changes nothing.

</do>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/checks.md`

</knowledge>
