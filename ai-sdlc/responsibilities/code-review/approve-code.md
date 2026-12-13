# Approve code

<when>

- The verdict is approved and its status is success.
- Every merge-ready check passes.

</when>

<do>

- Move the issue to the merge state (<fact>tracker.labels:swap</fact>).

</do>

<then>

- Next: `ai-sdlc/responsibilities/merge/queue-a-merge.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/merge-ready.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
