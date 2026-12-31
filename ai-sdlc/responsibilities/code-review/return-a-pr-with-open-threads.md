# Return a PR with open threads

<when>

- The verdict is approved.
- A review thread is not resolved, a PR comment has no answer, or a formal request for changes stands.

</when>

<do>

- Post the <fact>tracker.markers:not-ready</fact> marker. List the threads and the comments.
- Move the issue back to green.
- Release the claim.

</do>

<do-not>

- Do not count this as a new review round.
- Do not send it to a person.

</do-not>

<then>

- Next state: green.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/review/merge-ready.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
