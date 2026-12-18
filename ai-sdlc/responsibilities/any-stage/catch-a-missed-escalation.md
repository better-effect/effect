# Catch a missed escalation

<when>

- A sweep runs.
- The newest verdict requests changes in round 5 or later, with a finding that needs a decision.
- No "needs a person" or <fact>tracker.markers:answer</fact> marker follows it.

</when>

<do>

- Add the effect `comment` with the marker <fact>tracker.markers:needs-a-person</fact>. Name the escalation that was missed.
- Add the effect `add-label` with the label <fact>tracker.labels:waiting-on-a-person</fact>.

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
