# Apply an agreed decision

<when>

- Two counted picks of a decision issue name the same option, and yours is the newer one.

</when>

<do>

- Check the question against the list of what models never decide again. When the list holds it, add no agreement: send the decision to a person.
- Otherwise: add the effect `comment` with the marker <fact>tracker.markers:decided-by-models</fact> and the option.
- When the issue has no label <fact>tracker.labels:decided-by-models</fact>, add the effect `add-label` with it after that comment. Without it, no waiting item goes on.
- The runner reads an agreed decision as decided for each item that waits for it: no effect is needed for the waiting items.
- Put the decision issue in the state "approval": add the effect `swap-state-label` from `decide` to `approval`, with the row `agreed-pick`. It waits for a person, and no work waits for it. The outcome is `handed-off` with the release reason `waiting`.

</do>

<do-not>

- Do not close the decision issue. A person approves or rejects it.
- Do not write the decision into the decision log. That happens after the approval.

</do-not>

<then>

- The question is on the list of what models never decide: `ai-sdlc/responsibilities/decide/send-a-decision-to-a-person.md`.
- Otherwise: go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/decisions/model-decisions.md`
- `ai-sdlc/common-knowledge/decisions/decision-quorum.md`
- `ai-sdlc/common-knowledge/decisions/decision-policy.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
