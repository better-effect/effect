# The factory board

The factory board is one web page. It shows the runners, their slots, the jobs, the open pull requests, the totals of the last 24 hours and the newest events of the factory. It reads GitHub through a small server on your machine. The browser keeps the comments that it read in IndexedDB. The board has no database of its own.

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

- A new page shows the stored comments at once. The store keeps the comments of the last 24 hours, the time of the last good read and the time of the last full read. The head shows the age of the last good read, and `open PRs unknown` until the first read of the pull requests ends. The first read after that takes only the changes, so a reload does not restart the 10 minutes. When the newest stored comment is older than 24 hours, the first read is a full read.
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
- `EXPIRED`: the newest marker is a claim, and its lease is in the past. Under a stopped runner it shows the note `claim left at stop`.
- `IDLE`: the newest marker is a release or a trace, or the slot has no marker since the start line.
- `NOT STARTED`: the start line marks the slot `not-started`.
- `JOB`: the slot runs a job, and the row shows that job.
- `STOPPED`: the runner is stopped.

## The other parts

- Jobs show who holds each job now, or `nobody` with the time of the last lease. The run of a job links to its lease comment.
- An idle slot shows the time of its last run.
- Open pull requests show the stage, the checks, the verdict and who holds the issue. Click a column head to sort by it. Click it again to turn the order. The head keeps the focus after the click and after each render.
- The lists `PR stage` and `PR author` filter the open pull requests.
- The last 24 hours show the runs, the outcomes, the tokens and the cost of each runner. A dash means that no run of the runner reported the number.
- Events show the newest 50 markers. A token count has a space between the thousands, like the other numbers on the page.
- The contributor list, the sort and the filters keep their choice in the address, for example `?contributor=<login>&sort=updated&order=desc&stage=green&author=<login>`.
- `By model` and the stop lines follow the contributor list.
- The head counts the comments that the board cannot read, with a link to the first one.
