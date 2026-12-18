# The verdict status

- The commit status is named `review/verdict`. It is set on the head commit. Add the effect `verdict-status` with the state and the description, after the `comment` of the verdict.
- Only the code reviewer sets it. A plan review or a RED review sets no status.
- `success`: approved, and no thread, comment or formal review stands open.
- `pending` with the description `NOT READY`: approved, and one of those stands open.
- `failure`: changes requested.
- Only `success` counts for merge-ready.
- Submit findings as a comment review. Never use the formal "Approve" or "Request changes".

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
