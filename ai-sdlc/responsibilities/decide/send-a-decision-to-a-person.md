# Send a decision to a person

<when>

- Two counted picks of a decision issue name different options.
- Or the question of a decision issue is on the list of what models never decide.

</when>

<do>

- Add the effect `comment` with the marker <fact>tracker.markers:models-disagree</fact>, both options and both reasons. For a question that models never decide, say which line of the list it meets.
- Add the effect `add-label` with the label <fact>tracker.labels:waiting-on-a-person</fact> on the decision issue. This is the row `picks-differ`.
- The outcome is `handed-off` with the release reason `waiting`.
- Leave the items that wait for it as they are.

</do>

<do-not>

- Do not ask a third agent.
- Add no effect `comment` with that marker for a void pick or for a quorum that cannot come.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/decisions/model-decisions.md`
- `ai-sdlc/common-knowledge/decisions/decision-quorum.md`
- `ai-sdlc/common-knowledge/decisions/what-models-never-decide.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
