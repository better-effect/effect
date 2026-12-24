# Return a plan that a spec contradicts

<when>

- A synced spec contradicts a plan that is past the plan state.

</when>

<do>

- Post the <fact>tracker.markers:spec-changed</fact> marker: the doc, the heading, and why it contradicts.
- Move the issue back to plan. This is the row `spec-contradicts`.

</do>

<do-not>

- Do not touch an issue in the merge state.

</do-not>

<then>

- Next state: plan.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
