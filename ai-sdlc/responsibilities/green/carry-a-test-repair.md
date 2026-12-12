# Carry a test repair

<when>

- A finished test repair cannot be pushed, only because of conflicts in implementation files.
- Or the issue is marked as a system change.

</when>

<do>

- Carry the test commits on your branch without a change. They are only in the clone of the writer of the tests. When your clone does not hold the commit that the <fact>tracker.markers:tests-ready</fact> marker names, release the claim with the reason `blocked` and pick another item.
- On a system change: add the implementation of the plan, run the full preflight, and push the test commits and the implementation together.
- Post the <fact>tracker.markers:tests-carried</fact> marker.
- Move the issue to red review. Release the claim.

</do>

<then>

- Next state: red review.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/pipeline/green-carries-red-commits.md`
- `ai-sdlc/common-knowledge/pipeline/system-change.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
