# Carry a test repair

<when>

- A finished test repair cannot be pushed, only because of conflicts in implementation files.

</when>

<do>

- Carry the test commits on your branch without a change. They are only in the clone of the writer of the tests.
- When your clone does not hold the commit that the <fact>tracker.markers:tests-ready</fact> marker names: the tests are lost, and only a person decides whether RED writes them again. Ask a person as `ai-sdlc/responsibilities/any-stage/ask-a-question.md` says, add no effect `push`, and skip the rest of this list.
- Add the effect `comment` with the marker <fact>tracker.markers:tests-carried</fact>.
- Add the effect `swap-state-label` from `green` to `red-review`, with the row `tests-carried`. The outcome is `handed-off` with the release reason `handoff`.

</do>

<then>

- The commit is missing: `ai-sdlc/responsibilities/any-stage/ask-a-question.md`.
- Next state: red review.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/pipeline/green-carries-red-commits.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
