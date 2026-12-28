# The team and staffing

## The team

The team is a set of roles. A role is one job. The route of its state in `ai-sdlc/routes/by-state.md` names its files. The runner picks and claims for each role, and a session gets one work order. Sessions run on several machines and coordinate only through the issue tracker.

Work belongs to a role, never to the worker who started it. When a worker stops, or its lease expires, any free worker of the same role takes the work over.

Each role below has a short definition, its files, recommended models and its responsibilities, grouped like a RACI matrix:

- **Responsible:** the role does this work.
- **Accountable:** the role answers for this result. Each result has one accountable role.
- **Consulted:** another role asks this role before or during its work.
- **Informed:** the role learns the outcome.

The recommended models are a starting point, not a rule. A person who starts a runner chooses the models of its slots, within the constraints of section "Staffing".

### Systems that act

- The merge queue runs the full check on each queued PR, then merges it or ejects it.
- The tracker closes the issue when its PR merges.

Not assigned yet: no role is responsible for a failed check or a conflict on a draft PR whose issue is still in planning, plan review or RED review.

## Staffing

The runner `pnpm contribute` keeps each slot busy: it picks an item, gives a new harness session one work order, and ends the harness after the item. A worker slot works every role that its model may work. The single-job slots (sweep, triage, watch, polish, heal) run on the intervals of `ai-sdlc/common-knowledge/limits.md`.

- **Other vendor:** A reviewer runs on a model from another vendor than the author of the work it reviews. When none is available, `ai-sdlc/common-knowledge/claiming/what-you-may-work.md` sets the order of the allowed levels.
- **GPT models:** the review model and its effort (`ai-sdlc/repository/config/models.md`) name the GPT model of the review sessions. A person may choose another GPT model that the harness lists in the questions of the start. A model does not start or wake another GPT model by itself.
- **Two workers:** The test writer and the implementer of one issue are different workers.
- **Combining roles:** One session may hold several roles only if none of them reviews work that another of them writes.
- **Model:** Every model may take every role. The vendor rules above still hold.
- **Scheduled check:** The runner starts the sweep job, the triage job and the watch job at the intervals of `ai-sdlc/common-knowledge/limits.md`. A person starts the naming pass.
- **Worker id:** Each session has one worker id: `<login>/<machine>/<prefix>-worker-<n>`. A subagent has no id and works under its parent's claim.

While slots are limited, every slot works to get open PRs merged: code review and the merge queue, conflicts, red CI, and the RED, GREEN and plan steps of issues with an open PR. No slot plans or plan-reviews an issue without an open PR until the open PRs are merged or the owner says otherwise. Two kinds of issue stay pickable during this pause: every `priority:P0` issue, and every issue that an open PR waits on through a `Depends on` line. Pickable rule 4 does not change.

Review staffing: the number of review sessions, their slot names and their model are in the repository config: `ai-sdlc/repository/config/models.md` and `ai-sdlc/repository/config/slots.md`.

A worker gets one line: the worker id, the model and its work order. The work order is in `ai-sdlc/common-knowledge/team-tools/work-order.md`.
