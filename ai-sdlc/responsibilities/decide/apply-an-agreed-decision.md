# Apply an agreed decision

<when>

- Two counted picks of a decision issue name the same option, and yours is the newer one.

</when>

<do>

- Post the <fact>tracker.markers:decided-by-models</fact> marker with the option.
- On each item that waits for the decision: replace the dependency with the "decided by" line. The item is free again.
- Put the decision issue in the state "approval". It waits for a person, and no work waits for it.

</do>

<do-not>

- Do not close the decision issue. A person approves or rejects it.
- Do not write the decision into the decision log. That happens after the approval.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/decisions/model-decisions.md`
- `ai-sdlc/common-knowledge/decisions/decision-quorum.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
