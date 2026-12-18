# Approve code

<when>

- The verdict is approved and its status is success.
- Every merge-ready check passes.

</when>

<do>

- Add the effect `swap-state-label` from `code-review` to `merge`, with the row `code-approve`.
- The row `code-approve` has the release reason `waiting`. The outcome is `handed-off` with the release reason `waiting` (`ai-sdlc/common-knowledge/team-tools/work-order.md`). The runner keeps the claim through the swap and releases it after the swap. An approval is no hand-off: the rule "release before the swap" does not apply. The list of allowed effects of code review holds no `queue-pr`, so the queue is the work of the next run, in the state merge.

</do>

<then>

- Next state: merge. `ai-sdlc/responsibilities/merge/queue-a-merge.md` is the step of the run in that state.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/merge-ready.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
