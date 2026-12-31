# The factory board

The factory board is one web page with tabs. It shows the runners, their slots, the jobs, the open pull requests, the totals of the last 24 hours and the newest events of the factory. It reads GitHub through a small server on your machine. The browser keeps the comments that it read in IndexedDB. The board has no database of its own.

## Start the board

```sh
pnpm factory-board
```

The command builds the page and serves it on your machine. It prints an address such as `http://127.0.0.1:4180/`. Open that address in a browser. Set `PORT` to use another port. An empty `PORT` means the default port. The printed address holds the port that the server listens on.

## Before you start

1. Install the GitHub CLI `gh`.
2. Run `gh auth login` one time.
3. You make no token and you type no token. The server of the board runs `gh auth token --hostname github.com` when it starts. It keeps the token in its memory only. The token does not go to the browser, to a file or to a log.
4. When `gh` is missing or not logged in, `pnpm factory-board` prints the cause and `gh auth login`, and stops with an error code.

## The server

- The page sends each read to its own address under `/api/`. The server sends on only the comment reads of the repository and GraphQL queries.
- It refuses each other request with `403`. That includes a GraphQL mutation, and a request from another host or another page.
- A request body of more than 64 KiB gets the answer `413`.
- When GitHub refuses the token, the server asks `gh` one more time and tries the read again one time.
- A call to GitHub that does not end in 20 seconds stops. When GitHub does not answer, the server sends `502` with the header `x-factory-board: unreachable`, and the page shows the cause `network: github not reachable`. A `502` that GitHub sends itself has no such header, and the page shows the cause `http 502`.
- When the port is in use, the server prints the cause one time and stops with an error code.

## What the board reads

- A new page shows the stored comments at once. The store keeps the comments of the last 24 hours, the time of the last good read and the time of the last full read. The head shows the age of the last good read, and `open PRs unknown` until the first read of the pull requests ends. Until then the PRs tab label has no count, the Overview says `open PRs unknown`, and the Overview and the Diagnostics tab say in one line that the findings of the PRs are not read yet. The first read after that takes only the changes, so a reload does not restart the 10 minutes. When the newest stored comment is older than 24 hours, the first read is a full read.
- With no stored comments, the first read takes the comments of the last 24 hours, the sweep log of the last 7 days and the open pull requests.
- Each 30 seconds the board reads only what changed.
- Each 10 minutes it reads everything again, so a deleted comment disappears.
- A hidden tab does not read. It reads at once when you show it again, but never sooner than 5 seconds after the last read.
- After a failed read, the board keeps its data and tries again after 30 seconds. After a limit failure it waits until the limit resets. Showing the tab again does not shorten this wait.

## The state of the read

- `LIVE`: the last read worked, or the last good read is not older than 90 seconds.
- `STALE`: the last read failed and the last good read is older than 90 seconds. A line under the head gives the cause. The word changes by the clock, once a second, with no new read.
- `ERROR`: no read has worked yet. The same line gives the cause.

All clock times on the page are UTC, and the page says so. A time that the board cannot read shows as `unknown`. A long title is cut with `…` and the full title shows as a tooltip. The cause is `401 the token of gh is refused`, `403 limit` or `429 limit` with the reset time, a network message, an HTTP status or a bad answer.

## The status of a runner

A runner is one pair of a login and a machine. It comes from a `CONTRIBUTE START` line.

- `RUNS`: the start line has no end line, and the runner shows a sign of life. The sign is a fresh `beat=` field, or a live lease, or a start line that is younger than 30 minutes.
- `NO STOP LINE`: the start line has no end line, and no sign of life. The runner crashed or was lost. The card shows the last sign.
- `STOPPED`: the start line has an end line. The card shows the reason, the number of runs and the outcomes.
- `NO START LINE`: the card of an old worker id. The id has no start line, so the machine is unknown.

## The status of a slot

The newest marker of the slot decides.

- `WORKS`: the newest marker is a claim, and its lease is in the future.
- `EXPIRED`: the newest marker is a claim, and its lease is in the past. Under a stopped runner a claim as the newest marker is always `EXPIRED` with the note `claim left at stop`, whether its lease is in the future or in the past. The run shows the result `left at stop` and ends at the stop.
- `IDLE`: the newest marker is a release or a trace, or the slot has no marker since the start line.
- `NOT STARTED`: the start line marks the slot `not-started`.
- `JOB`: the slot runs a job, and the row shows that job.
- `STOPPED`: the runner is stopped.

## The tabs

The head holds one link for each tab. The address of a tab is a hash, for example `http://127.0.0.1:4180/?contributor=<login>#/runs`. The query keeps the contributor, the sort and the filters when you change the tab. An address that names no tab, or an unknown tab, opens the Overview.

- `Overview` (`#/`): the findings that need attention. It shows one line for each rule that has findings, the first five rules, and each line links to the Diagnostics tab. A rule with one finding shows the sentence of that finding. A link to all findings follows the heading. The number in the heading is the number of findings. Then one line for each runner with its status and its slot counts, the holders of the jobs, the open pull requests by stage and the totals of the last 24 hours. A stage link opens the PRs tab with that stage chosen and adds an entry to the history, so Back returns to the Overview. A click with the meta, ctrl or shift key, or with another mouse button, is left to the browser.
- `Runners` (`#/runners`): the cards of the runners and the jobs. The address `#/runners/<login>_<machine>` scrolls to one card. A link of the Overview uses it.
- `PRs <n>` (`#/prs`): the open pull requests. The lists `PR stage` and `PR author` show on this tab only.
- `Runs <n>` (`#/runs`): the totals of the last 24 hours, then one row for each run. The totals count TRACE markers and say `traces`; the tab and its table count runs. A run starts with a claim, and its end is a release or a trace. The start time shows the date as `MM-DD hh:mm:ss` when the run did not start today (UTC). Click a row, or press the start time button, to show its markers under the row. Click it again to close them. A click on a link in the row does not open it. The key `run=` in the address keeps the open run. Click a column head to sort. The keys `runsort=` and `runorder=` keep the sort.
- `Events` (`#/events`): the newest 50 markers.
- `Diagnostics <n>` (`#/diagnostics`): the findings in one block for each rule that has findings, in the order of the level and the rule. The head of a block has the level, the rule, a sentence with the count and what to do, one time. Under it a table lists the findings of the rule, each with a link to its evidence. A rule with one finding shows the sentence of that finding, its link and what to do. Then a table of the stages with the open pull requests, the held ones, the failed checks and the oldest update. The label of the tab has the colour of the level HIGH when a finding of that level exists. The number in the tab label and in the heading is the number of findings.

The number in a tab label follows the contributor list. A finding that has no login, such as D-06 and D-17, stays in the list for each contributor.

## Diagnostics

A finding has a level and a rule. The list shows the levels in the order HIGH, MEDIUM, LOW. In a level the rules go in the order of their number, and then the oldest first. The Diagnostics tab groups the findings by rule: the block of a rule has one group sentence with the count, for example `22 PRs wait in a review stage and nobody holds them · oldest 15 d 12 h`. The limits are in `ze-factory/apps/factory-board/src/config.ts`.

| Rule | Level  | Condition                                                                                                                                                                                                    | What to do                                                                      |
| ---- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| D-01 | HIGH   | A slot has a claim with a lease that ended more than 5 minutes ago.                                                                                                                                          | Look at the machine of the runner. The sweep releases the claim when it runs.   |
| D-02 | HIGH   | A slot of a stopped runner still holds its claim (this rule replaces D-01 for that slot).                                                                                                                    | Start the runner again, or release the claim by hand.                           |
| D-03 | HIGH   | A runner has a start line, no stop line and no sign of life.                                                                                                                                                 | Look at the machine of the runner. Stop it with a stop line, or start it again. |
| D-04 | HIGH   | An issue has 2 or more TRACE markers with the outcome `failed` in 24 hours. It belongs to the author of its open PR, else to the newest failing worker.                                                      | Read the TRACE markers of the issue and fix the cause before the next run.      |
| D-05 | MEDIUM | A slot has worked on one issue for more than 2 hours.                                                                                                                                                        | Read the newest markers of the run. Stop the run when it makes no progress.     |
| D-06 | MEDIUM | Nobody holds the job `sweep` and at least one slot works.                                                                                                                                                    | Start a runner with a sweep slot, or run the sweep by hand.                     |
| D-07 | MEDIUM | A pull request is approved and has failed checks.                                                                                                                                                            | Fix the failed checks. The verdict stands for the reviewed head only.           |
| D-08 | MEDIUM | A pull request waits in `merge`, `code-review`, `red-review` or `plan-review` for more than 8 hours and nobody holds it. The wait counts from the newer of the PR update and the newest marker on its issue. | Start a runner for this stage, or take the item by hand.                        |
| D-09 | MEDIUM | The issue of a pull request has the label `wait:owner`.                                                                                                                                                      | Answer the question of the issue.                                               |
| D-10 | MEDIUM | A pull request closes no issue.                                                                                                                                                                              | Add a Closes line with the issue to the body of the PR.                         |
| D-11 | LOW    | The issue of a pull request has no stage label.                                                                                                                                                              | Add the stage label to the issue.                                               |
| D-12 | LOW    | The stage label of a pull request differs from the stage of its issue.                                                                                                                                       | Set the stage label of the PR to the stage of its issue.                        |
| D-13 | LOW    | The issue of a pull request has the label `blocked`.                                                                                                                                                         | Remove the cause of the block, then remove the label blocked.                   |
| D-14 | LOW    | A TRACE marker has off-path 3 or more.                                                                                                                                                                       | Read the TRACE of the run and fix the step that left the path.                  |
| D-15 | LOW    | A runner has TRACE markers with no tokens or no price.                                                                                                                                                       | Update the runner so that its TRACE reports the tokens and the price.           |
| D-16 | LOW    | A runner has slots with an old worker id and no start line.                                                                                                                                                  | Update the runner and start it with a start line.                               |
| D-17 | LOW    | The board cannot read one or more comments.                                                                                                                                                                  | Open the first comment that is not read and fix its marker.                     |

## The other parts

- Jobs show who holds each job now, or `nobody` with the time of the last lease. The run of a job links to its lease comment.
- An idle slot shows the time of its last run.
- Open pull requests (tab `PRs`) show the stage, the checks, the verdict and who holds the issue. Click a column head to sort by it. Click it again to turn the order. The head keeps the focus after the click and after each render.
- The lists `PR stage` and `PR author` filter the open pull requests.
- The last 24 hours show the traces (the TRACE markers), the outcomes, the tokens and the cost of each runner. A dash means that no TRACE of the runner reported the number.
- Events show the newest 50 markers. A token count has a space between the thousands, like the other numbers on the page.
- The contributor list, the sort and the filters keep their choice in the address, for example `?contributor=<login>&sort=updated&order=desc&stage=green&author=<login>`.
- `By model` and the stop lines follow the contributor list.
- The head counts the comments that the board cannot read, with a link to the first one.
