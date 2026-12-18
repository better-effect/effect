# Handle a refused write

<when>

- You are a single-job session: a sweep, a watch, a polish or a heal pass.
- A call to the tracker, to the remote of version control or of the pick tool did not succeed: a write or a read.
- Or the breaker of the scope of your next call is open.
- Not for a refusal by a local hook: that is the result of a check, and your step says how to fix its cause.

</when>

<do>

- Give the failure its class. Take the first line of the list of classes that is true. A response that no line names is never a success.
- Read the count of the operation: the larger of the ledger of the host and the newest `retry` line of the item for that action. Add the attempt that failed to the ledger.
- Do the recovery line of the class, and only that line.
- Before each attempt, read the breaker of the scope. Send no request while it is open.
- Before each write on the item, verify your ownership. While it is unknown, write nothing on the item.
- When the count reaches the budget of the class, follow the line "used up" of its recovery.
- When your run ends before the operation succeeds, write its `retry` line in the trace note, with the class, the action and the count.

</do>

<do-not>

- Do not retry in a loop, and do not retry past the budget.
- Do not push or post a marker while your ownership is unknown.
- Do not send a write again after a timeout before a read shows that it did not land.
- Do not treat a failed read as an empty list.

</do-not>

<then>

- The operation succeeded: go back to your task.
- The recovery gives an outcome: finish the run with that outcome.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/failures/failure-classes.md`
- `ai-sdlc/common-knowledge/failures/outage-breaker.md`
- `ai-sdlc/common-knowledge/failures/failed-reads.md`
- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/claiming/runs-and-slots.md`

</knowledge>
