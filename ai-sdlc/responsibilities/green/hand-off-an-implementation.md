# Hand off an implementation

<when>

- The change is pushed. Or an adopted PR already does what the plan says.
- All spec cases pass. No stub is left. The preflight passes.
- No frozen path differs from the frozen commit. The PR is within <fact>limits:pr-size</fact>. Every finding has an answer.

</when>

<do>

- Post the <fact>tracker.markers:implementation-ready</fact> marker.
- Move the issue to code review (<fact>tracker.labels:swap</fact>).
- Release the claim. Remove the worktree.

</do>

<then>

- Next state: code review.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/review/round-number.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`
- `ai-sdlc/common-knowledge/claiming/claiming-work.md`
- `ai-sdlc/common-knowledge/limits.md`

</knowledge>
