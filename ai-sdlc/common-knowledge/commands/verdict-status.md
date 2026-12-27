# The verdict status

- The commit status is named `review/verdict`. It is set on the head commit. Add the effect `verdict-status` with the state and the description, after the `comment` of the verdict.
- Only the code reviewer sets it. A plan review or a RED review sets no status.
- The description is `<word> round <n> by <model>`. `<word>` is `APPROVED` for `success`, `NOT READY` for `pending`, `CHANGES REQUESTED` for `failure`.
- `success`: approved, and no thread, comment or formal review stands open.
- `pending`: approved, and one of those stands open.
- Only `success` counts for merge-ready.
- Submit findings as a comment review. Never use the formal "Approve" or "Request changes".

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
