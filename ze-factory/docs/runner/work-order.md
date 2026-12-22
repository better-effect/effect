# Runner: the work order, its inputs and its measurements

Package: `ze-factory/domain/work-order`. It does the input files of a work order, the measurements that run before an order and the checks of a result file.

The scenarios of the work order, with the kind, the end state and the test id, stand in [work-order-scenarios.md](work-order-scenarios.md).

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

The runner reads the tracker before it writes the order, and it saves each read as a file in `inputs/`. A step reads the file in place of the call. The files are: `issue.md`, `issue-comments.json`, `markers.txt`, `claim-markers.txt`, `dependencies.json`, `linked-issues.json`, `pr.json`, `pr-comments.json`, `pr-reviews.json`, `pr-review-comments.json`, `pr-checks.json`, `pr-threads.json`, `body-history.json`, `failed-logs/<run>.log`, `files-changed.txt`, `diff.patch`, `queue-state.json`, `next-question.json` and `transitions.md`.

- The runner lists the failed checks of the PR and reads the log of each failed job, except the checks `Verdict`, `CI` and `review/verdict`. Each log goes to `failed-logs/<run>.log`, cut to its last lines.
- It reads the blockers of the issue into `dependencies.json`.
- It reads the newest question number into `next-question.json` (`newest`, `next`). When the read fails, the file holds `error` and the run goes on.
- It reads all comments of the issue, and all comments and reviews of the PR, on all pages. The files `issue-comments.json`, `pr-comments.json`, `pr-reviews.json` and `pr-review-comments.json` hold them.
- It reads the merge state of the PR into `pr.json` (`mergeState`).
- It reads the state, the head and the merge queue entry of a PR in the merge queue into `queue-state.json`. When the newest queue event is a removal, the file also holds `groupChecks`: the runs of the merge group (`name`, `conclusion`, `runId`), read through `MergeQueuePort.groupRuns` (one `gh api` read of the workflow runs of the event `merge_group`, at most 50, only the runs of this PR created before the removal). The log of each failed run goes to `failed-logs/<run>.log`, at most 10 logs. A run with no log has `logOmitted: true`. When the read fails, `groupChecks` is `{ error }` and the run goes on. The read also fails, with the text `the merge group run of PR #<n> is not among the newest 100 merge group runs`, when the page of 100 runs is full and none of its runs fits the PR: the file then says so in `{ error }`.
- `pr-reviews.json` holds each review of the PR with `id`, `author`, `state`, `commitId`, `body`, `submittedAt` and `url`. It is the input of the step that dismisses an old request for changes.
- It reads the review threads of the PR into `pr-threads.json` in red, green, code review and merge, when the item has a PR. The file holds `pull`, `totalCount`, `truncated`, `threads` and `error`. Each thread has its node id (`id`), `isResolved`, `path`, the first comment (`first`) and the newest comments (`recent`, at most 20). Each comment has `author`, `createdAt` and `body`. The `id` is the value of the field `thread` of a thread effect. The file is cut to 200000 bytes in tiers: a long body ends with a `[cut: ...]` line, then a resolved thread loses its comments, then each thread keeps only a short first comment, and last each thread keeps only `id` and `isResolved`. Every thread keeps `id` and `isResolved` in each tier. `truncated` is true when a tier past the first was used. Code: `ze-factory/domain/work-order/src/input-bounds.ts`.
- It reads the saved texts of the issue body into `body-history.json` in plan, plan review, red review and code review. The file holds `issue`, `totalCount`, `truncated`, `edits` (oldest first, each with `editedAt` and `text`) and `error`. An issue body with no edit gives an empty list. The read asks GitHub for the oldest saved text and the newest 30. The file keeps the first entry and the newest edits that fit in 200000 bytes. `truncated` is true when `edits` holds fewer entries than `totalCount`, so the edits between the first entry and the newest ones are missing.
- Every input file has a bound of 200000 bytes. The five list files (`issue-comments.json`, `pr-comments.json`, `pr-reviews.json`, `pr-review-comments.json`, `pr-checks.json`) and the same files of a request hold `totalCount`, `truncated` and the list in `comments`, `reviews` or `checks`. A list over the bound first cuts each body at 20000 characters, then keeps the first item and the newest items that fit. The size is the size of the whole file as written, with its indent and its commas, and a JSON file is never cut by bytes: it stays valid JSON for a list of any size, with `truncated` true and `totalCount` set. `issue-comments.json` and `pr-comments.json` show `trusted` for each comment. Code: `ze-factory/domain/work-order/src/input-cut.ts`.
- Any other file (not a JSON file) over the bound ends with a last line `[cut: <n> more bytes; <where to read the rest>]`, and its entry in the order says `cut`. A failed log keeps its last 400 lines and cuts each line at 2000 characters. `linked-issues.json` cuts each title and marker line at 300 characters.
- When a read of `pr-threads.json` or `body-history.json` fails, the file holds the class and the message in `error`, the list is `null`, and the run goes on. This is the rule of `next-question.json`.

## The kind of an order and its texts

- The rules of an order follow its kind (`orderKindOf` in `ze-factory/domain/work-order/src/order-rules.ts`). An order with no worktree is a read order. An order whose worktree can push is a write order. An order with a detached worktree and no push is a review order.
- A write order keeps the commit rule and the gate rule. A review order has no commit rule, works in a detached worktree and runs no gate. A review or read order says `Push is not an effect of this state.` and holds no other sentence about a push or about commits that are not pushed. A read order runs a test, a build or a measurement only in a scratch worktree.
- The last line of the answer part names the gates of a red or green state and the number of follow-ups. A wrong result file has its own budget, `MAX_INPUT_ROUNDS` (5), kept in `intakeRounds` of the run record. A gate failure, a refused effect and a tree that is not clean share `MAX_GATE_ROUNDS` (3), kept in `gateRounds`. A round of one budget uses up none of the other. `ai-sdlc/common-knowledge/limits.md` agrees with the constants. A result with the outcome `blocked` and a `cause` that starts with `environment:` needs no record: the runner gives it the trace class `environment`, counts it against no item, and tries the item again after the cooldown. A `trace.read` path under the main clone or the worktree is cut to a relative path at the intake. A second result of a decide run may leave out the effects that are done: the runner takes the done prefix as implied, and a repeat that changes a done effect is refused.
- A review with the independence `waived` says that it runs under `--any-reviewer` and is no independent review.
- When the head of the PR of a write order is in another repository, the run ends before the model with the cause `pull-head-in-fork`. The comparison of the two repository names ignores case, and the run logs the event `pull-head-in-fork` with both names. The order of another kind never takes the branch of a fork as its branch.
- The order records the branch that a push goes to (`targetBranch` in the run record): `issue-<n>`, or the head branch of the PR when it is in this repository. A detached worktree does not change it.
- A follow-up of a gate says which effects of earlier rounds are done, and names the work order as `<run folder>/work-order.md`. `linked-issues.json` takes the newest marker of a linked issue only from the comments of trusted authors.
- The scratch lint step adds one empty line to each measured file and restores the files through the git port.
