# Apply an agreed decision

<when>

- Two counted picks of a decision issue name the same option, and yours is the newer one.

</when>

<do>

- Check the class of the decision again. When it is not reversible, post no agreement: send the decision to a person.
- Otherwise: post the <fact>tracker.markers:decided-by-models</fact> marker with the option.
- On each item that waits for the decision: replace the dependency with the "decided by" line. The item is free again.
- Put the decision issue in the state "approval". It waits for a person, and no work waits for it.

</do>

<do-not>

- Do not close the decision issue. A person approves or rejects it.
- Do not write the decision into the decision log. That happens after the approval.

</do-not>

<then>

- The class is not reversible: `ai-sdlc/responsibilities/decide/send-a-decision-to-a-person.md`.
- Otherwise: go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/decisions/model-decisions.md`
- `ai-sdlc/common-knowledge/decisions/decision-quorum.md`
- `ai-sdlc/common-knowledge/decisions/decision-policy.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
