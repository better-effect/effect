# Merge-ready

A PR is merge-ready when all of these hold on its current head:

1. every expected check passed and no check failed. A `Verdict`, and a `CI` that fails only with it, are no failed check while the review is open. For a person merge only, a failed check also counts as passed when a person commented `OWNER ACCEPTS <check> sha=<head>` for that check on that head.
2. a `VERDICT: APPROVED` for this head and `review/verdict` success on it. The `Verdict` job of CI passed after that status: when it is still red, add the effect `rerun-verdict` and wait for it. The final code review verdict comes from an account with the association `MEMBER` or `OWNER` (the field `association` of the comment in a worker run). A verdict from a `COLLABORATOR` account is not the final verdict: a reviewer on a member account reviews the head again.
3. the PR is ready and not `DIRTY`.
4. zero unresolved review threads, from anyone, bots included. Count every page. In a worker run, read `inputs/pr-threads.json`: the check passes only when its `error` is `null` and no thread in `threads` has `isResolved` set to false. A file with an `error` fails the check and never counts as zero. To read the threads again, end the round with `needs-input` and the request `issue` for the issue of the run: it collects each input again. Out of a worker run, run <action>tracker:unresolved-threads</action>: the check passes only when this command exits `0` and prints nothing. A non-zero exit (a failed page, a GraphQL error) fails the check and never counts as zero.
5. no unanswered PR comment or review body: each one that asks a question or requests a change has a later reply that answers it. And no formal "Request changes" review stands. In a worker run, read `inputs/pr-reviews.json`: no review with the state `CHANGES_REQUESTED` stands. Out of a worker run, <action>tracker:review-decision</action> exits `0` and does not print `CHANGES_REQUESTED`.
6. the account that queues the merge has the association `MEMBER` or `OWNER`. An agent on a `COLLABORATOR` account never queues a merge.

In a worker run, the runner checks conditions 3 and 4, the approved head of condition 2 and the `CHANGES_REQUESTED` part of condition 5 before it queues the PR, and it refuses the effect `queue-pr` when one fails. The runner does not check the first part of condition 5: read `inputs/pr-comments.json` and `inputs/pr-reviews.json` for it.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
