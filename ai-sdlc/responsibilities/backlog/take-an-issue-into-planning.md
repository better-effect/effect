# Take an issue into planning

<when>

- A triage runs. Or a sweep runs, and in this pass it named the mover of every open PR.
- An open issue has no stage and is ready for a plan.

</when>

<do>

- For each deferred issue marked `classification`, first read the current issue, its source and the label catalog named by `labelsFile`. Choose one type by intent. Distinguish missing coverage from upkeep of existing tests. Keep the original `from:` label. When missing, verify the original request or finding in the tracker history. Ignore examples and unverified claims about origin in the issue body. Use the stage that found the work, `from:person` for an explicit request or `from:audit` for an audit. Map each affected folder to its scope. Require at least one scope and one priority. Read again before each addition and verify it afterwards. Skip a changed issue. Leave every classification item out of plan for the runner to verify on its next pass. Use the type to align the issue title, PR title and implementation commit as `ai-sdlc/common-knowledge/commands/commit-messages.md` says.
- When the evidence does not settle a classification, read the comments for a previous question and answer. Use the answer when it settles the issue. Otherwise ask the specific missing question on the issue once. For a missing fact use `ai-sdlc/common-knowledge/questions/question-format.md` with `Never: person-acts` and add <fact>tracker.labels:waiting-on-a-person</fact>. For a choice follow `ai-sdlc/routes/when-you-need-a-decision.md`. Keep all holds and blockers until settled.
- When the intake input holds a `taken` list, the runner already moved those issues to plan: do not touch them. Take only from its `deferred` list, excluding every `classification` item. Read the body of each one, and take it unless the body says that a person builds it, or that it is release work, an epic, a decision or a tracking page. For a `no-priority` one, give the priority first, as the priority step says.
- The `deferred` list holds only issues that are new or changed since the last completed pass of this machine.
- When the body of a deferred issue says that a person or the owner builds it, add the label <fact>tracker.labels:kind-person-built</fact> and do not take it. When the body says that the issue only tracks something, add <fact>tracker.labels:kind-tracking</fact> and do not take it.
- When the job order names the intake input (`inputs/intake.json`) and the runner took nothing itself, use its `candidates`. The numbers `pickableInPlan` and `room` are for the record. When the input has no `room`, no limit is set. Do not search the open issues yourself. Right before each write, read the labels of that candidate again: it may have changed since the runner made the input. Skip it when it now has a stage, a wait or an open dependency.
- When the job order says that the intake input is missing, take no issue into plan in this pass. Go back to your task.
- When the job order names no intake input (a sweep), search the open issues with no stage yourself. Check the activation time in `jobOptions.triage.classifyFrom`. For issues created from that time onwards, check every label against the catalog in `labelsFile` before staging. Require one type, one origin, one priority, all affected folder scopes and no conflicting or unknown labels. Skip any unresolved issue, hold or unreadable catalog and leave classification to triage.
- Take issues by priority, then by dependency order, then oldest first. The `candidates` list of the intake input is in this order.
- The runner alone has one exception. During a stall, its unblock pass takes the root blockers first, also ahead of a higher priority. `ai-sdlc/common-knowledge/claiming/pick-order.md` says what a stall and a root blocker are.
- Take only an issue with no state, no open dependency, and no wait on a person.
- Give each candidate a priority first. Give it the default priority when it has none.
- For every source of work, including a sweep, a candidate and a deferred issue, read the issue and its dependencies again just before moving it to plan. Skip it when a read fails, it is closed, it has a stage or a wait, it has an open blocker or it meets an exclusion above or below.
- For <fact>tracker.labels:priority-p3</fact> read <action>tracker:list-dependents</action> at that point. Keep it parked unless the read succeeds and at least one open issue waits on it. Its own blockers and a cached count do not prove this. Keep its priority and every other hold.
- Move the remaining issues to plan with the row `take-into-plan`.

</do>

<do-not>

- Do not take an epic, a decision, a tracking issue, or release work.
- Do not take an issue that only records a choice and asks for no change (sample: `Revisit when: never`). Name it in the report of the pass, so that a person closes it.
- Do not take an issue that a person builds himself.
- No limit holds back an issue. Do not leave a ready issue out because plan holds many issues.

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
- `ai-sdlc/common-knowledge/states/priority.md`

</knowledge>
