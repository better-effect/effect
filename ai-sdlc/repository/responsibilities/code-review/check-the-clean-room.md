# Check the clean room

<when>

- You review code.

</when>

<do>

- The runner ran the clean-room check before the push of the head, with the upstream copy of the main clone, and pushed only after it found no shared line. Do not run it again. A passing PR check is no pass: the CI runner has no upstream copy, so the check skips there and exits 0.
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
