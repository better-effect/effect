# Runner: the work order, its inputs and its measurements

Package: `ze-factory/domain/work-order`. It does the input files of a work order, the measurements that run before an order and the checks of a result file.

## Measurements before the order in plan and plan review

- The runner made it at `origin/main`, installed and built it, and ran the base check and changed-lint in it before your order. Read those files first, and run a measurement again only after you change the plan text.
- The runner ran `build:plan-base-check` on the saved body of the issue before your order.
- In plan and plan review, the runner makes a scratch worktree at `origin/main` before your order. It runs the plan-base check and the changed-lint check in it, and writes the results into `inputs/`. `inputs/measurements.md` names the worktree. Read these files first. Run a measurement again only after you change the plan text.

## The route of a decision issue

- Run `tracker:read-newest-decision-marker`. When it prints a question, a disagreement or an agreement: the decision is not open for picks. When the newest is a question or a disagreement and the label `tracker.labels:waiting-on-a-person` is missing, add the effect `add-label` of that label. The outcome is `blocked` with the reason `blocked` and a `cause`. Go back to your task.

## The input files that replace a read of the tracker

The runner reads the tracker before it writes the order, and it saves each read as a file in `inputs/`. A step reads the file in place of the call. The files are: `issue.md`, `issue-comments.json`, `dependencies.json`, `linked-issues.json`, `pr.json`, `pr-comments.json`, `pr-reviews.json`, `pr-review-comments.json`, `pr-checks.json`, `failed-logs/<run>.log`, `files-changed.txt`, `diff.patch`, `queue-state.json` and `transitions.md`. The text that the steps had before follows.

- List the failed checks with `tracker:list-pr-checks`, read the log of each with `tracker:read-failed-log`,
- read the log of each failed job (`tracker:list-pr-checks`)
- No open issue blocks it in the tracker: `tracker:list-dependencies`.
- They are comments on the issue and on its PR: `tracker:read-issue` and `tracker:read-pr` return all of them.
- read the comments of both, on all pages, with `tracker:read-issue` and `tracker:read-pr`, and route
- read `tracker:pr-merge-state`.
- as `tracker:read-pr` lists it in `comments`
- Check the head and the queue entry with `tracker:queue-state` (`headRefOid`, `mergeQueueEntry.state`); `gh pr view` has no `mergeQueueEntry` field. Check the issue with `tracker:read-issue-state`: open while the PR is queued, closed after the merge.
