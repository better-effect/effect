# Pick an item of your activity

<when>

- The prompt names one activity: planning, plan review, red, red review, green or code review.
- You hold no claim.

</when>

<do>

- Take the first item in the pick order that is in the state of your activity and that no agent holds.

</do>

<do-not>

- Do not take an item in another state.
- Do not take an item that another agent holds.
- Do not take an issue that waits on a person.

</do-not>

<then>

- You have an item: go back to your task.
- There is no item: `ai-sdlc/responsibilities/work/wait-for-work.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/claiming/pick-order.md`
- `ai-sdlc/common-knowledge/claiming/pickable.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
