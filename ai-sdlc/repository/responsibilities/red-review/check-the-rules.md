# Check the rules in the tests

<when>

- You review tests.

</when>

<contract>

- judgment: model: whether each test file meets the standards rows of the issue.

</contract>

<do>

- The runner ran the clean-room check before the push, with the upstream copy of the main clone, and pushed only after it found no shared line. Do not run it again.
- Check the whole of each file against the standards rows of the issue, not only the changed lines.
- Check that a touched test file that the plan marks for conversion is converted whole.

</do>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/checks.md`
- `ai-sdlc/repository/knowledge/code.md`
- `ai-sdlc/repository/knowledge/sources.md`
- `ai-sdlc/repository/knowledge/migration.md`

</knowledge>
