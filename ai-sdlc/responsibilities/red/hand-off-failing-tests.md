# Hand off failing tests

<when>

- The spec compiles and fails for the right reason.
- Every acceptance criterion has a case.
- The commits hold only the test files and the stubs of the plan. The draft PR is open. A system-change issue has no PR: its commit sha is on the issue.

</when>

<do>

- Post the <fact>tracker.markers:tests-ready</fact> marker. Its round is the count of the earlier tests ready markers on the item, plus one. A red review round between them does not change this count.
- Move the issue to red review. A system-change issue moves to green instead: its tests are only in your clone, and the implementer carries them and pushes them before red review.
- Release the claim. Keep the work branch.

</do>

<do-not>

- Do not write the implementation of an issue for which you wrote the tests.

</do-not>

<then>

- Next state: red review. For a system-change issue: green.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/review/round-number.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`
- `ai-sdlc/common-knowledge/claiming/claiming-work.md`
- `ai-sdlc/common-knowledge/commands/branches.md`

</knowledge>
