# Reject a model decision

<when>

- The person rejected a model decision.

</when>

<do>

- Post the <fact>tracker.markers:rejected-by-a-person</fact> marker on the decision issue, with the reason and the decision of the person.
- File a new issue for the change that the rejection needs. Name each merged PR that used the decision, the compensating change and the check that proves it.
- Move each open item that used the decision back to plan. Name the new issue on it. This is the row `rejected-decision-replan`.
- Close the decision issue as rejected. Keep the picks in it. This is the row `person-rejects`.

</do>

<do-not>

- Do not delete the rejected pick.
- Do not undo merged work yourself. The new issue carries that work.
- Do not edit or delete a marker of the decision issue. The record stays whole.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/waiting-on-a-person/record-a-decision-in-the-log.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/decisions/model-decisions.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
