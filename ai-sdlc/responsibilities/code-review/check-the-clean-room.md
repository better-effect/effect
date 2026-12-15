# Check the clean room

<when>

- You review code.

</when>

<do>

- Run the clean-room check. It must find no shared line.
- Run it in your worktree with the upstream copy of the main clone, as the check file says. A passing PR check is no pass: the CI runner has no upstream copy, so the check skips there and exits 0.
- Check that nothing reads like the upstream code.
- Check each new entry in the allow list: one exact line, a generic idiom, with its reason.
- Report a pattern in the allow list as a critical finding.
- Send any other overlap to a person as a question.

</do>

<then>

- Next: `ai-sdlc/responsibilities/code-review/review-security.md`.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/commands/clean-room-check.md`
- `ai-sdlc/repository/knowledge/code/clean-room.md`

</knowledge>
