# Pick an item of your activities

<when>

- The prompt names one or more activities: planning, plan review, red, red review, green or code review.
- You hold no claim.

</when>

<do>

- List your candidates in the states of your activities: planning is `plan`, plan review is `plan-review`, red is `red`, red review is `red-review`, green is `green`, code review is `code-review` and `merge`. When the prompt names more than one activity, give one `--states` list with the states of all of them. From the first run, use the form of <action>pick:next</action> that takes `--states`, as the setup file says. Without the states, the list holds lines of other states.
- Take the first line that you can claim.

</do>

<do-not>

- Do not take an item in a state that is not yours.
- Do not take an item that another agent holds.
- Do not take an issue that waits on a person.
- Do not wait for someone to assign an item.

</do-not>

<then>

- You have an item: go back to your task.
- There is no item: `ai-sdlc/responsibilities/work/wait-for-work.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/claiming/list-candidates.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
