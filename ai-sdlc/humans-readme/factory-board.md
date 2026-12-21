# The factory board

The factory board is one web page. It shows the runners, their slots, the jobs, the open pull requests, the totals of the last 24 hours and the newest events of the factory. It reads GitHub from your browser. It has no server of its own and no database.

## Start the board

```sh
pnpm factory-board
```

The command builds the page and serves it on your machine. It prints an address such as `http://127.0.0.1:4180/`. Open that address in a browser. Set `PORT` to use another port. An empty `PORT` means the default port. The printed address holds the port that the server listens on.

## Make a token

1. Open the token settings of GitHub and make a fine-grained token.
2. Choose the access `Public repositories (read-only)`.
3. Paste the token into the form of the board and press `save token`.

The browser keeps the token in `localStorage`. The page sends it only to `api.github.com`. The button `forget token` removes it, stops the read that runs, drops its result and starts the next read from nothing. With no token, the page shows only the form and sends no read.

## What the board reads

- The first read takes the comments of the last 24 hours, the sweep log of the last 7 days and the open pull requests.
- Each 30 seconds the board reads only what changed.
- Each 10 minutes it reads everything again, so a deleted comment disappears.
- A hidden tab does not read. It reads at once when you show it again, but never sooner than 5 seconds after the last read.
- After a failed read, the board keeps its data and tries again after 30 seconds. After a limit failure it waits until the limit resets. Showing the tab again does not shorten this wait.

## The state of the read

- `LIVE`: the last read worked, or the last good read is not older than 90 seconds.
- `STALE`: the last read failed and the last good read is older than 90 seconds. A line under the head gives the cause. The word changes by the clock, once a second, with no new read.
- `ERROR`: no read has worked yet. The same line gives the cause.

All clock times on the page are UTC, and the page says so. A time that the board cannot read shows as `unknown`. A long title is cut with `…` and the full title shows as a tooltip.

The cause is `401 bad token`, `403 limit` or `429 limit` with the reset time, a network message, an HTTP status or a bad answer.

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

- Jobs show who holds each job now, or `nobody` with the time of the last lease.
- Open pull requests show the stage, the checks, the verdict and who holds the issue.
- The last 24 hours show the runs, the outcomes, the tokens and the cost of each runner. A dash means that no run of the runner reported the number.
- Events show the newest 50 markers.
- The contributor list keeps the choice in the address as `?contributor=<login>`.
- The head counts the comments that the board cannot read, with a link to the first one.
