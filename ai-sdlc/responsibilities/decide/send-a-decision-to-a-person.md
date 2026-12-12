# Send a decision to a person

<when>

- Two agents picked different options of a decision issue.
- Or the question of a decision issue is on the list of what models never decide.

</when>

<do>

- Post the <fact>tracker.markers:models-disagree</fact> marker with both options and both reasons. For a question that models never decide, say which line of the list it meets.
- Mark the decision issue as waiting on a person.
- Leave the items that wait for it as they are.

</do>

<do-not>

- Do not ask a third agent.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/decisions/model-decisions.md`
- `ai-sdlc/common-knowledge/decisions/what-models-never-decide.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
