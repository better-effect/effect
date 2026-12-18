# Catch a missed escalation

<when>

- A sweep runs.
- The newest verdict requests changes in round 5 or later, with a finding that needs a decision.
- No "needs a person" or <fact>tracker.markers:answer</fact> marker follows it.

</when>

<do>

- Post the <fact>tracker.markers:needs-a-person</fact> marker. Name the escalation that was missed.
- Mark the issue as waiting on a person.

</do>

<then>

- Next state: the same state, waiting on a person.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/round-number.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
