# Pick an item of your activities

<when>

- The prompt names one or more activities: planning, plan review, red, red review, green or code review.
- You hold no claim.

</when>

<do>

- List your candidates in the states of your activities: planning is `plan`, plan review is `plan-review`, red is `red`, red review is `red-review`, green is `green`, code review is `code-review` and `merge`. When the prompt names more than one activity, give one `--states` list with the states of all of them. Give only the states of the activities that the prompt names. Build the list from your prompt, not from an example. For example, red and green give `red,green`, and plan review and code review give `plan-review,code-review,merge`. A RED and GREEN worker copied a longer example list into its first pick twice and had to pick again (#3165, #882, 14 Dec). The order of the states in the list does not matter: the tool orders the lines. From the first run, add `--states` to <action>pick:next</action>, as the setup file says. Without the states, the list holds lines of other states.
- Take the first line that you can claim.
- When the prompt names an item, check it before you list candidates. Its stage label must be a state of your activities, and it must meet each condition of `ai-sdlc/common-knowledge/claiming/pickable.md`. Then claim it with no pick run. When it fails one condition, say which in your trace note, and list your candidates as above (#2632).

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
