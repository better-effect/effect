# Post an answer

<when>

- The answer settles the question on a work issue.
- The decision record and its enforcing issue exist.

</when>

<do>

- Post the <fact>tracker.markers:answer</fact> marker on the work issue. Link the decision record.
- Remove the wait on a person.
- Move the issue to the state that the answer names (<fact>tracker.labels:swap</fact>).

</do>

<do-not>

- Do not post an answer that the person did not give.

</do-not>

<then>

- Next state: the state that the answer names.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
