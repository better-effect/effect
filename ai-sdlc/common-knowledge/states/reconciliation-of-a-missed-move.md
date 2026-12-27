# Reconciliation of a missed move

- A missed move is a pending row of the transition table: its event is on the item, and its label move or another postcondition did not land.
- Every stage uses one mechanism. The route of the source label finds the event as the newest marker. The repair row of the source state then writes only the missing postconditions. It posts no second event.
- No responsibility, sweep step or tool moves a label in another way. The heal pass only proposes a repair, for a difference that no repair row covers.
- The pick tool does not list a plan review, a red review or a code review after its verdict. Until it does, the heal pass names such an item as a sign, and a run with that item named in its prompt does the repair row.
- The repair of each stage:
  - Plan: the event is the plan ready marker. The row is `plan-handoff-swap-repair`.
  - Plan review: the event is a plan verdict that approves. The row is `plan-verdict-swap-repair`, from plan review or from plan.
  - Red: the event is the tests ready marker. The row is `red-handoff-swap-repair`. A plan verdict that approves a plan with no RED files gives `red-no-red-files-repair`.
  - Red review: the event is a test verdict that approves the `sha=` of the newest tests ready marker. The row is `tests-approve`, with no event.
  - Green: the event is the implementation ready marker for the head of the PR. The row is `green-handoff-swap-repair`. A code verdict that approves after it gives `approval-swap-repair`.
  - Code review: the event is a code verdict that approves the current head. The row is `code-approve`, with no event. A code verdict that asks for changes on the current head gives `code-changes-swap-repair`: the runner does that move with no session.
  - Merge: the event is the queued marker, or the queue request. The recovery of the row `merge-queue` applies.
- The claim of a repair follows the rules of claiming work. The repair holds the claim of the label state, and the row ends with the release of the row.

## A second pass writes nothing

- A run that repairs reads each postcondition first, and it skips each one that holds. When all hold, it writes nothing.
- The runner skips the old pick line of a later run: the first pass moved the label. It creates no ref and posts no marker.
- So the second pass of a missed move makes zero writes, in each stage.
- Sample: a RED run posts the tests ready marker and releases, and its swap does not land. Pass 1 claims the red line, takes `red-handoff-swap-repair`, swaps the label to red review and releases. Pass 2 comes with the same old red line. The label is red review, so the line is old. Pass 2 writes nothing.

## A changed head stops an old queue entry

- Each queue request names the approved commit as the head that it expects. The queue refuses another head.
- Before each queue request, also a retry after a lost response, read the head and the queue entry. When the head is not the approved commit, do not queue. Start the merge route at its first line: `merge-new-head` withdraws the merge.
- Sample: pass 1 queues the PR, and the response is lost. A push then makes a new head. Pass 2 reads the head and finds the new commit. It sends no queue request and takes `merge-new-head`.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
