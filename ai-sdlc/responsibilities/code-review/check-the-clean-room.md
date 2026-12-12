# Check the clean room

<when>

- You review code.

</when>

<do>

- Run the clean-room check. It must find no shared line.
- Check that nothing reads like the upstream code.
- Check each new entry in the allow list: one exact line, a generic idiom, with its reason.
- Report a pattern in the allow list as a critical finding.
- Send any other overlap to a person as a question.

</do>

<then>

- Next: `ai-sdlc/responsibilities/code-review/review-security.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/clean-room-check.md`
- `ai-sdlc/common-knowledge/code/clean-room.md`

</knowledge>
