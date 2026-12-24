# Take an issue into planning

<when>

- A triage runs. Or a sweep runs, and in this pass it named the mover of every open PR.
- Plan has fewer pickable issues than the intake limits ask for.

</when>

<do>

- When the intake input holds a `taken` list, the runner already moved those issues to plan: do not touch them. Its `room` is what is left. Take only from its `deferred` list. Read the body of each one, and take it unless the body says that a person builds it, or that it is release work, an epic, a decision or a tracking page. For a `no-priority` one, give the priority first, as the priority step says.
- When the job order names the intake input (`inputs/intake.json`) and the runner took nothing itself, use its `pickableInPlan`, `room` and `candidates`. Do not count the issues in plan and do not search the open issues yourself. Right before each write, read the labels of that candidate again: it may have changed since the runner made the input. Skip it when it now has a stage, a wait or an open dependency.
- When the job order says that the intake input is missing, take no issue into plan in this pass. Go back to your task.
- When the job order names no intake input (a sweep), count the pickable issues in plan right before you take the first one.
- Take issues by priority, then by dependency order, then oldest first. The `candidates` list of the intake input is in this order.
- Take only an issue with no state, no open dependency, and no wait on a person.
- Move each one to plan. Give it the default priority when it has none. This is the row `take-into-plan`.

</do>

<do-not>

- Do not take an epic, a decision, a tracking issue, or release work.
- Do not take an issue that a person builds himself.
- Do not take more in one pass than the limit. With the intake input, do not take more than its `room`. When `room` is 0, take none.

</do-not>

<then>

- Next state: plan.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`
- `ai-sdlc/common-knowledge/claiming/pick-order.md`
- `ai-sdlc/common-knowledge/states/backlog.md`

</knowledge>
