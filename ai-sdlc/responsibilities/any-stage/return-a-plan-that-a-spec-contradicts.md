# Return a plan that a spec contradicts

<when>

- A synced spec contradicts a plan that is past the plan state.

</when>

<do>

- Add the effect `comment` with the marker <fact>tracker.markers:spec-changed</fact>: the doc, the heading, and why it contradicts.
- Add the effect `swap-state-label` back to plan, with the row `spec-contradicts`.
- The outcome is `handed-off` with the release reason `handoff`.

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
