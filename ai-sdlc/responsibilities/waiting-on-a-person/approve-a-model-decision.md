# Approve a model decision

<when>

- The person approved a model decision.

</when>

<do>

- Add one entry to the newest part of the decision log. Use the next free id.
- Write the question, the picked option, and that two models picked it and the person approved it.
- Post the <fact>tracker.markers:approved-by-a-person</fact> marker with the id on the decision issue.
- Close the decision issue. This is the row `person-approves`.

</do>

<do-not>

- Do not add anything that the picks and the person did not say.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/places/decision-log.md`
- `ai-sdlc/common-knowledge/decisions/model-decisions.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`

</knowledge>
