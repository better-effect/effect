# Check the clean room

<when>

- You review code.

</when>

<do>

- Run the clean-room check. It must find no shared line.
- Run it in your worktree with the upstream copy of the main clone, as the check file says. A passing PR check is no pass: the CI runner has no upstream copy, so the check skips there and exits 0.
- Check that nothing reads like the upstream code.
- Send any other overlap to a person as a question.

</do>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/checks.md`
- `ai-sdlc/repository/knowledge/code.md`

</knowledge>
