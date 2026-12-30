# Catch a missed escalation

<when>

- A sweep runs.
- The newest verdict requests changes, with a finding that needs a decision.
- No "needs a person" or <fact>tracker.markers:answer</fact> marker follows it.
- At least 5 verdicts of the same stage came after the newest approval of that stage. With no approval, every verdict of the stage counts.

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
