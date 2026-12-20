# Runner: the work order, its inputs and its measurements

Package: `ze-factory/domain/work-order`. It does the input files of a work order, the measurements that run before an order and the checks of a result file.

## Measurements before the order in plan and plan review

- In plan and plan review, the runner makes a scratch worktree at `origin/main` before the order. It installs and builds there, and runs the plan-base check (`build:plan-base-check`) on the saved body of the issue, and the changed-lint check on the files of the plan.
- It writes the results into `inputs/`. `inputs/measurements.md` names the worktree. The model reads these files first and runs a measurement again only after it changes the plan text.

## The route of a decision issue

- Before the runner builds a decide order, it reads the newest decision marker of the issue (`decideRoute` in `ze-factory/domain/work-order/src/route.ts`).
- A question or a disagreement: the decision is not open for picks. The runner ends the run with no model. The outcome is `blocked`. It adds the label `tracker.labels:waiting-on-a-person` when it is missing.
- An agreement of models: the runner ends the run with no model. The outcome is `blocked`.
- A `picked-by` label of the vendor of the slot: the runner ends the run with no model. The outcome is `stopped`.
- Otherwise the runner gives the order of `pick-an-option`.

## The input files that replace a read of the tracker

The runner reads the tracker before it writes the order, and it saves each read as a file in `inputs/`. A step reads the file in place of the call. The files are: `issue.md`, `issue-comments.json`, `markers.txt`, `claim-markers.txt`, `dependencies.json`, `linked-issues.json`, `pr.json`, `pr-comments.json`, `pr-reviews.json`, `pr-review-comments.json`, `pr-checks.json`, `failed-logs/<run>.log`, `files-changed.txt`, `diff.patch`, `queue-state.json`, `next-question.json` and `transitions.md`.

- The runner lists the failed checks of the PR and reads the log of each failed job, except the checks `Verdict`, `CI` and `review/verdict`. Each log goes to `failed-logs/<run>.log`, cut to its last lines.
- It reads the blockers of the issue into `dependencies.json`.
- It reads the newest question number into `next-question.json` (`newest`, `next`). When the read fails, the file holds `error` and the run goes on.
- It reads all comments of the issue, and all comments and reviews of the PR, on all pages. The files `issue-comments.json`, `pr-comments.json`, `pr-reviews.json` and `pr-review-comments.json` hold them.
- It reads the merge state of the PR into `pr.json` (`mergeState`).
- It reads the state, the head and the merge queue entry of a PR in the merge queue into `queue-state.json`.
