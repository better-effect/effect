# Apply an agreed decision

<when>

- Two counted picks of a decision issue name the same option, and yours is the newer one.

</when>

<do>

- Check the class of the decision again. When it is not reversible, add no agreement: send the decision to a person.
- Otherwise: add the effect `comment` with the marker <fact>tracker.markers:decided-by-models</fact> and the option.
- On each item that waits for the decision: replace the dependency with the "decided by" line: the effect `remove-dependency` with the decision issue as the blocker, and the effect `edit-issue-body` with the whole new body in a file of the run folder. The item is free again.
- Put the decision issue in the state "approval": add the effect `swap-state-label` from `decide` to `approval`, with the row `agreed-pick`. It waits for a person, and no work waits for it. The outcome is `handed-off` with the release reason `waiting`.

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
