# The verdict status

- The commit status is named `review/verdict`. It is set on the head commit.
- `success`: approved, and no thread, comment or formal review stands open.
- `pending` with the description `NOT READY`: approved, and one of those stands open.
- `failure`: changes requested.
- Only `success` counts for merge-ready.
- Submit findings as a comment review. Never use the formal "Approve" or "Request changes".
