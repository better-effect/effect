# Transition table: green to merge

- This file holds the rows of green, code review and merge, and the rows that start in more than one state. The rules of the fields, the inventory, the source states, the inputs, the guards, the events, the postconditions and the recovery are in the first part of the transition table, in the same folder.

## Rows: green

- `tests-carried`: green to red review.
  - From: green.
  - Entry: `in-green-by-kind-of-plan` "a finished test repair cannot be pushed" and "the plan is a test repair without implementation files".
  - Inputs: the newest <fact>tracker.markers:tests-ready</fact> marker and its `sha=`.
  - Guards: the repair cannot be pushed only because of conflicts in implementation files. The clone of the run holds the commit that the tests-ready marker names. When it does not, the row ends with no event: release with the reason `blocked`, with the effect `add-label` of the label <fact>tracker.labels:waiting-on-a-person</fact> as its record.
  - Event: <fact>tracker.markers:tests-carried</fact>.
  - To: red review.
  - After: the test commits are on the branch unchanged.
- `green-handoff`: green to code review.
  - From: green.
  - Entry: `in-green` "conflict" when no frozen path conflicts, "a verdict that requests changes", and "failed check, not ready, queue ejected, merge check failed or merge withdrawn". `in-green-by-kind-of-plan` "the plan is a test repair without implementation files" and "Otherwise". The task that checks a change in green, at its last step.
  - Inputs: the frozen evidence when the history holds a <fact>tracker.markers:tests-ready</fact> marker. The head of the PR.
  - Guards: the change is pushed, or an adopted PR already does what the plan says. All spec cases pass, and no stub is left. The local gates pass on the head that the row hands off. The preflight of CI on the pushed head is the heavy gate. A red CI sends the item back to green. No frozen path differs from the frozen commit. The PR is within <fact>limits:pr-size</fact>. Each critical finding has an answer. The PR is ready, not a draft.
  - Event: <fact>tracker.markers:implementation-ready</fact>, with the head sha.
  - To: code review.
  - After: the release comes before the swap, with the reason `handoff`. The worktree is removed.
  - Recovery: missing frozen evidence rejects the row. Take `stop-frozen-line-missing` or `stop-frozen-commit-missing`.
- `green-dispute`: green to red.
  - From: green.
  - Entry: `in-green` "not ready or a verdict that requests changes, and the fix needs a change to a frozen path". The GREEN conflict step, when a frozen path conflicts or a frozen test fails after a merge of main.
  - Guards: the fix needs a change of a frozen path. The run changed and pushed no frozen path.
  - Event: <fact>tracker.markers:dispute</fact>, on the issue.
  - To: red.
  - After: the order is the event, the swap, then the release with the reason `handoff`.
- `green-plan-gap`: green to plan.
  - From: green.
  - Entry: the GREEN steps that implement or check a change, when the change needs a file that the plan does not list.
  - Guards: no written convention of a one-line addition covers the file.
  - Event: <fact>tracker.markers:plan-gap</fact>, with the files and why the change needs them.
  - To: plan.
  - After: the PR is a draft. The branch and the PR stay.
- `lint-plan-gap`: green to plan.
  - From: green.
  - Entry: the task that checks a change in green, at the lint plan gap step.
  - Guards: a lint rule needs files that the plan does not list. This row wins over `green-plan-gap`.
  - Event: <fact>tracker.markers:lint-plan-gap</fact>, with the files.
  - To: plan, as the step names it.
  - After: the PR is a draft. The branch and the PR stay.
- `approval-swap-repair`: green to code review.
  - From: green.
  - Entry: `in-green` "a verdict that approves, and the newest GREEN READY marker is newer than the newest RED READY marker".
  - Evidence: the newest stage marker is a code verdict that approves, and a <fact>tracker.markers:implementation-ready</fact> marker is newer than the newest <fact>tracker.markers:tests-ready</fact> marker.
  - Event: none. No code change.
  - To: code review. Never merge: a head that changed after the approval needs a new review.
- `green-handoff-swap-repair`: green to code review.
  - From: green.
  - Entry: `in-green` "green ready".
  - Evidence: the newest stage marker is <fact>tracker.markers:implementation-ready</fact>, and its `sha=` is the head of the PR.
  - Event: none. No code change and no second implementation ready marker.
  - To: code review.

## Rows: code review

The rows of code review are in the order of the route. The first row whose guards hold wins.

- `code-conflict`: code review to green.
  - From: code review.
  - Entry: `in-code-review` "the PR conflicts with the main branch".
  - Guards: the PR conflicts with main. This guard comes before each other guard of code review.
  - Event: <fact>tracker.markers:conflict</fact>, on the issue. No verdict.
  - To: green.
- `code-failed-check`: code review to green.
  - From: code review.
  - Entry: `in-code-review` "a check on the PR failed".
  - Guards: a check on the head failed, and the PR has no conflict.
  - Event: <fact>tracker.markers:failed-check</fact>, with the link of the failed run, the head and the failing file and case. A cause outside the PR adds its issue.
  - To: green.
  - After: the release reason is `handoff`.
- `code-approve`: code review to merge.
  - From: code review.
  - Entry: `in-code-review` "the newest verdict is a VERDICT: APPROVED for the current head and its verdict status is success". Both lines of `in-code-review-by-kind-of-pr`, through the verdict and its status.
  - Inputs: the <fact>tracker.markers:implementation-ready</fact> marker, the head sha, and the frozen evidence when the history holds a <fact>tracker.markers:tests-ready</fact> marker.
  - Guards: each check of the review ran on this head. No critical finding. Each merge-ready check of `ai-sdlc/common-knowledge/review/merge-ready.md` passes on the head. The unresolved-thread guard holds only when <action>tracker:unresolved-threads</action> read every page, exited 0 and printed nothing.
  - Event: <fact>tracker.markers:verdict-approved</fact> on the PR, with `stage=code-review` and the head sha. When the route line finds this verdict already there, the event is none.
  - To: merge.
  - After: the verdict status of the head is success.
- `code-open-threads`: code review to green.
  - From: code review.
  - Entry: the step that sets the verdict status, when the status is pending.
  - Guards: the verdict approves the head. The thread read succeeded on every page, and a thread is open, or a PR comment has no answer, or a formal request for changes stands.
  - Event: <fact>tracker.markers:not-ready</fact>, with the threads and the comments.
  - To: green.
  - After: the verdict status of the head is pending. The round does not count as a new review round.
- `code-changes`: code review to green.
  - From: code review.
  - Entry: `after-a-verdict` "the verdict has an unresolved decision finding" and "no critical finding is disputed or repeated", after a code verdict. `after-a-verdict` "Otherwise", after the decision issues of the disputed findings.
  - Guards: at least one critical finding, and its fix is no plan gap.
  - Event: <fact>tracker.markers:verdict-changes-requested</fact> on the PR.
  - To: green.
  - After: the verdict status of the head is failure.
- `code-changes-swap-repair`: code review to green.
  - From: code review.
  - Entry: none. The runner does this move with no session.
  - Evidence: the newest stage marker is <fact>tracker.markers:verdict-changes-requested</fact> of code review, and its `sha=` is the head of the PR.
  - Event: none. No second verdict.
  - To: green.

## Rows: merge

The rows of merge are in the order of the route. A new head wins over every other row.

- `merge-new-head`: merge to code review.
  - From: merge.
  - Entry: `in-merge` "the head is not the approved commit".
  - Inputs: the head sha from `inputs/queue-state.json`, and the `sha=` of the newest approving code verdict.
  - Guards: the head is not the approved commit. A queue entry or an ejection does not change this.
  - Event: <fact>tracker.markers:merge-withdrawn</fact>, with the new commit.
  - To: code review.
- `merge-not-ready`: merge to green.
  - From: merge.
  - Entry: `in-merge` "the PR is not merge-ready any more".
  - Guards: the head is the approved commit. A merge-ready check fails: a check failed, a conflict came, or a thread, a comment or a formal review stands open. A failed thread read is no open thread: it is unknown, and no row fires.
  - Event: <fact>tracker.markers:merge-withdrawn</fact>, with the failed merge-ready checks.
  - To: green.
- `merge-retry`: merge to merge.
  - From: merge.
  - Entry: `in-merge-after-an-ejection` "the cause is outside the PR".
  - Guards: the queue state is "ejected", as `ai-sdlc/common-knowledge/review/queue-state.md` says. The cause is outside the PR. It is the first ejection of this head.
  - Event: <fact>tracker.markers:queue-retry</fact>, with the reason.
  - To: merge.
  - After: the PR is in the queue for the approved head.
- `merge-return`: merge to green.
  - From: merge.
  - Entry: `in-merge-after-an-ejection` "Otherwise".
  - Guards: the merge check failed, the PR has a conflict, or the queue ejected this head a second time or for a cause in the PR.
  - Event: <fact>tracker.markers:merge-check-failed</fact>, <fact>tracker.markers:conflict</fact> or <fact>tracker.markers:queue-ejected</fact>, for the cause.
  - To: green.
  - After: the release reason is `handoff`. The claim does not move to green.
- `merge-queue`: merge to merge, queued.
  - From: merge.
  - Entry: `in-merge` "Otherwise".
  - Inputs: the approved sha, the head sha and the queue entry, from `inputs/queue-state.json`.
  - Guards: the head is the approved commit. The PR is merge-ready. The issue waits on no person and holds no <fact>tracker.labels:system-change</fact> label.
  - Event: <fact>tracker.markers:queued</fact>, with the approved head.
  - To: merge.
  - After: the queue entry is set for the approved head. The release reason is `waiting`.
  - Recovery: after a lost response of the queue request, the runner reads the queue state back before any second request (`inputs/queue-state.json` shows it in the next order). The entry is set and the head is the approved commit: the queue step is done. Post the queued marker when it is missing, and go on. No entry, the head is the approved commit, and no add to the queue after the attempt start: request again within the budget. The head is another commit: do not queue again. Start the merge route again at its first line, so that `merge-new-head` decides.
- `merge-owner`: merge to merge, kept for a person.
  - From: merge.
  - Entry: `queue-a-merge` "the decision keeps the merge for a person".
  - Event: <fact>tracker.markers:ready-for-owner-merge</fact>, with the approved head and the decision.
  - To: merge.
  - After: the issue holds <fact>tracker.labels:waiting-on-a-person</fact>, and the release reason is `waiting`.
- `merge-done`: merge to closed.
  - From: merge.
  - Entry: the merge queue. No route line: the line "the PR is merged, or it is in the merge queue" only releases.
  - Event: none. The queue merges the PR, and the tracker closes the issue.
  - To: closed.

## Rows: more than one state

- `stop-frozen-line-missing`: green, code review or merge to red review.
  - From: green, code review, merge.
  - Entry: `by-state` "an input of the state is missing, or the tests-frozen line disagrees with the frozen commit".
  - Inputs: the frozen commit, from its authority, and the tests-frozen line.
  - Guards: the frozen commit has an authority, and the line is missing or names another commit.
  - Event: <fact>tracker.markers:frozen-line-missing</fact>, with the frozen commit and the link of the approving test verdict.
  - To: red review.
  - After: the release reason is `handoff`. The run does no work of the state.
- `stop-frozen-commit-missing`: green, code review or merge to red review.
  - From: green, code review, merge.
  - Entry: `by-state` "an input of the state is missing".
  - Guards: the history holds a <fact>tracker.markers:tests-ready</fact> marker, and no approving test verdict names its `sha=`.
  - Event: none. A comment names the input and its authority.
  - To: red review.
  - After: the release reason is `handoff`.
- `review-plan-gap`: red review or code review to plan.
  - From: red review, code review.
  - Entry: `after-a-verdict` "the verdict has an unresolved decision finding" and "no critical finding is disputed or repeated", when the fix of a critical finding is a plan gap.
  - Event: <fact>tracker.markers:verdict-changes-requested</fact> on the PR, then <fact>tracker.markers:plan-gap</fact> on the issue.
  - To: plan.
- `review-to-earlier-review`: red review or code review to an earlier review.
  - From: red review, code review.
  - Entry: as `review-plan-gap`, when only a new verdict of an earlier review can fix the finding.
  - Event: <fact>tracker.markers:verdict-changes-requested</fact>.
  - To: the label of that earlier review, for example plan review.
- `broken-pr-return`: plan review to plan, or red review to red.
  - From: plan, plan review, red review.
  - Entry: the sweep step that returns a broken PR before code review.
  - Guards: a check on the open PR failed, or the PR conflicts with main. Red review returns only for a conflict. An issue with a tests-ready marker returns only for a conflict. Plan review keeps the item when a newer plan-ready marker already answers the conflict or the failed check.
  - Event: <fact>tracker.markers:failed-check</fact> or <fact>tracker.markers:conflict</fact>.
  - To: plan from plan or plan review. Red from red review.
- `answer-moves`: a state waiting on a person to the state that the answer names.
  - From: each stage.
  - Entry: the question desk step that posts an answer on a work issue.
  - Guards: the person gave the answer, and its decision record and enforcing issue exist.
  - Event: <fact>tracker.markers:answer</fact>.
  - To: the state that the answer names.
  - After: no <fact>tracker.labels:waiting-on-a-person</fact> label. An issue that the answer says must close first blocks the item.
- `spec-contradicts`: a state past plan to plan.
  - From: plan review, red, red review, green, code review. Never merge.
  - Entry: the sync step that returns a plan that a spec contradicts.
  - Event: <fact>tracker.markers:spec-changed</fact>.
  - To: plan.
- `decision-amends-plan`: a state past plan review to plan review, or the same state.
  - From: red, red review, green, code review, merge.
  - Entry: the step that amends a plan after a decision.
  - Event: <fact>tracker.markers:plan-amendment</fact>.
  - To: the same state when the decision only removes items. Plan review otherwise.
- `rejected-decision-replan`: an open item that used a rejected decision to plan.
  - From: each stage.
  - Entry: the question desk step for a person who rejected a model decision.
  - Event: none. A comment names the new issue.
  - To: plan.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>

## Gaps

- No row covers the merge of an issue with <fact>tracker.labels:system-change</fact> yet. The command that queues a PR forbids the queue for it, and a person merges it. No route line routes it today: a person decides that route.
