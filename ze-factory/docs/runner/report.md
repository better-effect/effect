# The report of the runs

`pnpm contribute --report` prints what each run and the director did in the last 24 hours, and then the tables of the runs that ended. `--since <hours>` changes the window, and it also takes `15m`, `6h` or `2d`. The window is at most 8784 hours (366 days); a larger number is a usage error. `--from <UTC time>` with an optional `--to <UTC time>` names a window, for example `--from 2026-12-24T22:02:00Z --to 2026-12-24T22:18:00Z`. `--json` prints one JSON document with the fields `version`, `problem`, `activity` and `report`; its times are in milliseconds. The flag starts no session and no run, claims nothing, takes no lock and needs no session host.

- The report reads the event log `events.jsonl` in the home folder of the runner and the run folders that the `run-ended` events name. The runner keeps a run folder 14 days (30 days when the run failed or was blocked), so the report covers the last 14 days of run folders. A run folder that is gone counts in `unreadable`.
- The run folders are under the folder that `scratchFolder` names. The runner takes `scratchFolder` from the config file and reads it from the `.git` folder of the main clone. The config file of this repository names `../.worktrees/runs`, so the run folders are under `<main clone>/.worktrees/runs/`. They are not in `.git`, because a harness asks a person before each write into `.git`. Without a config file, it takes the folder from the path of a `transcript-saved` event, only when the path is absolute, has no `..` part and ends with the run id of the event. The report reads a run folder only when its run id has the form `<login>/<machine>/<slot>@<YYYYMMDDTHHMMSSZ>` and the folder lies under the root. A run id that fails this is counted in `unreadable` and its folder is not read. A `transcript-saved` event has the field `runId` (an older event has none, and then the report matches the path with the run ends). Without a config file, it takes the folder from the path of a `transcript-saved` event, only when the path is absolute, has no `..` part and ends with the run id of the event. The report reads a run folder only when its run id has the form `<login>/<machine>/<slot>@<YYYYMMDDTHHMMSSZ>` and the folder lies under the root. A run id that fails this is counted in `unreadable` and its folder is not read. A `transcript-saved` event has the field `runId` (an older event has none, and then the report matches the path with the run ends).
- The report reads the file once and skips the lines before the window by the time at the start of each line, without parsing them. So a broken line before the window is not counted.
- A broken line, a missing file or a missing run folder is counted in the line `unreadable: n`. It never stops the report.
- Package: `ze-factory/domain/run-report`. The functions are pure. The package reads files through the run files port of `ze-factory/domain/state`.

The activity comes first. It uses the event log only, so it also works beside a live director. The code is `ze-factory/domain/run-report/src/activity.ts`.

- Runs: one row for each run that ended in the window or still runs at its end. The total is the time from the claim to the end of the run. The parts add up to the total. When two parts overlap, the first of this list wins:
  - `checks`: a heavy job of the run runs.
  - `queue wait`: a heavy job of the run waits, also during the prepare of the worktree.
  - `effects`: the effects, the close of the session and the worktree, and the trace.
  - `requests`: the director does what the model asked for in an input request (the step `answer` of `op-times`). It is not the time of the model.
  - `answering`: the time between two operations of the director, after the first order was sent. In this time the model works. It includes the seconds until the director sees the result file.
  - `prepare`: the time until the first order was sent.
  - `other`: the rest of the finish steps.
- `rounds` counts the messages that were sent to the session. `gate rounds` counts the finishes that reached the gates.
- The cause of a stopped run is what stopped the director, for example a drain that passed its limit. Other causes keep their first and last 60 characters.
- Director: the starts, the stops, the drains with their length, the idle slot minutes by reason, the GitHub calls, and the queue wait by lane. An empty pick has the skip code with the most items as its reason. A slot minute is counted only from the first event of the log on.
- Loop and calls: the blocked loop, the largest gauges and the GitHub and git calls with the longest sum. A window with no gauges has no such part.
- Why idle: each time in the window in which at most `stall.maxRuns` slots held a run while the open PRs were at their limit. It shows the length, the reasons of the issues with an open PR, and the issues that hold back the most of them. The data is the newest `flow-stalled` event of that time ([claims.md](claims.md), section "A stall at the limit of open PRs"). A `flow-moving` event, a stop or a start of the runner ends it. With the unblock pass on ([jobs.md](jobs.md)), it also shows the issues that the director took into plan in this stall, the reasons for the roots that the newest pass left, and why a pass did not run. The code is `ze-factory/domain/run-report/src/why-idle.ts`.
- Ready buffer: the items that were made, adopted, missed, stale and dropped, the adopt rate (adopted orders of all orders), the median time saved, the median time of an order with and without a ready item, and the mean level in 12 equal parts of the window. The part is absent when the log has no `ready-` event. The code is `ze-factory/domain/run-report/src/ready-level.ts`.
- Waits for the owner: the open issues with the label `wait:owner`, from the newest `owner-waits` or `flow-stalled` event of the window. Each row shows the issue, its age in hours and the count of issues with an open PR that it holds back. The section says `none` when the window has no such event ([claims.md](claims.md), section "Issues that wait for the owner"). The code is `ze-factory/domain/run-report/src/owner-list.ts`.
- Health: the share of the slot time and of the run time with a model at work, the median queue wait of a run, and the median time from claim to hand-off.
- Open PRs: one row for each hour with an event of the flow. `opened here` counts the PRs that this runner opened. `merged` counts the merged PRs of the whole repository. `net` is the first number less the second, so it does not hold the PRs that other machines opened. `open` is the count of open PRs on the newest board of the hour: read the trend there. `new work` counts the runs that started a plan, a plan review or a red with no PR. `PR line missed` counts those that started while the slot could take a line with an open PR, and it must be 0. New work that frees a line with a PR is not missed. `fresh` counts the runs that started an item that nobody had touched. `started left` is the largest count of started items with no PR that a slot left while it started a fresh one and could take them. It must be 0. A P0, a line that a person put first and a line that frees a PR do not count there. Both need the key `flow.startedFirst`. Below the table the newest `pr-lines` event says why the lines wait and which gaps the team has ([claims.md](claims.md), section "The lines with an open PR"). After it, the newest fresh start says how many started items that slot could not take, and why. The key `prLines.everyMinutes` turns the events on. The code is `ze-factory/domain/run-report/src/pr-flow.ts`.
- Anomalies: `new-work-first` (a slot started new work while it could take a line with an open PR), `fresh-work-first` (a slot started a fresh item while it could take a started one), `long-run` (over 60 minutes), `same-failure` (a step failed again with the same text), `gate-twice` (a gate that passed ran again on the same head), `free-slot` (free for over 10 minutes while the pick listed items) and `decide-unstaffed` (the last event of this name counts open decision issues that no slot may pick; the text names the issues and the reason of each vendor).
- Events of version 2 carry the run id and the job id. For an older line, the report takes the run of the slot at that time, and it pairs heavy jobs by their wait and run times. An older log does not name the tree of a gate, so `gate-twice` then says only that the gate ran in more than one round.

The tables:

- Orders by state and outcome: `handed-off`, `no-turn`, `completed`, `failed`, `blocked` and `stopped`. The outcome `no-turn` is a run that released its item with no model turn and with no move of the item, for example a merge run whose PR waits in the merge queue. Its TRACE comment still says `handed-off`, so that an older runner can read it. A run that ends with another outcome counts as `other`. The state is the state in the `run-ended` event, or else the state in `work-order.json`. The causes of the failed and blocked orders are counted by their first 60 characters.
- Time per state in minutes, as median and maximum: claim to order, order to first result, first result to accepted, accepted to run ended. The times are the time inside the run id and the file times of `work-order.md`, the first result file (`result-1.json`, or else `result.json`), `result-accepted.json` and `run-ended.json`.
- Extra rounds: line 3 of each `work-order-N.md`, with each 40 hex sha as `<sha>` and each number as `N`. The groups are `refused effect`, `result file problems`, `gate failed` (counted by the name of the gate), `input request` and `other`.
- Verdicts by review state and model: one row for each review state (`plan-review`, `red-review`, `code-review`) and each model that worked in it. The code is `ze-factory/domain/run-report/src/verdicts.ts`.
  - `approved`: the accepted result moves the item forward. `changes`: the accepted result moves the item back to an author state. `closed`: the run completed the item and closed it. `no verdict`: each other end. The verdict is the target of the `swap-state-label` effect in `result-accepted.json`.
  - `sent back`: the approvals that did not hold. A later run in the window, in another state of the same issue, moved the item back to an author state of that review. For plan review this is a plan gap that red, red review, green or code review found. For code review it also counts a merge conflict or a failed check, so read it there with care.
  - `refused rounds`: the follow-ups for a refused effect or a wrong result file. `median tokens`: the median of the runs with a known count.
  - Use the table to judge a trial of a cheaper model in one review state. Compare the share of approvals and the share of `sent back` in the approvals of the two models. An item can be sent back days after its approval, so use a window that ends some days after the last trial run. The run folders stay 14 days.
- Moves back by cause: one row for each stage, target, table row and cause of the accepted results that moved an item to an earlier stage. The code is `ze-factory/domain/run-report/src/bounces.ts`.
  - The causes are `new file in a closed folder`, `conflict with main`, `stale plan base`, `lint or API gate of a listed file`, `failed CI check` and `other findings`. The cause comes from the words of the `summary` in `result-accepted.json`, so it is an estimate. A result with two causes counts once, under the first cause in this order.
  - The report prints counts only. It never prints the summary.
- Tokens: the sum and the median per state and per harness and model, and the three most expensive orders. The `run-ended` event carries `tokens`, `state`, `issue`, `harness` and `model` of the run. The count is `null` when the usage of the run is unknown. An older event has no count, so the report says how many orders have one.
- Heavy queue: the jobs and the wait (median, 90th percentile, maximum, in seconds) by kind (`gate`, `prepare`, `request`, `upkeep` or `check`). A log from before 2026-12-24 has `prepare` for every job that is no gate. A `heavy-ended` event has the field `kind`. An older event has none, and then the report takes the kind from the last `heavy-queued` event of the same slot that no `heavy-ended` event has used.
- Skips by reason: the `why` of the `line-skipped` events. Each reason that starts with `cooldown until` counts as `cooldown`. A skip that needs no read is written once for each item and text, so its count is a count of items, not of ticks.

At the end of a normal run, the runner prints the short form of the same report for that run only: the orders by state and outcome and the tokens.

Counts and tokens:

- The report counts one row for each run, also when the event `run-ended` is written twice after a crash.
- The tokens of a run are the tokens of the late usage fill (`trace-usage-filled`) when it exists, else the tokens of the `run-ended` event.
- A `run-ended` event with no run id counts in `unreadable`.
- The line `traces not posted: n` counts the runs whose trace note the tracker refused (`trace-unposted`). A run counts once, also when it was refused twice. A run whose later finish posted the note (the event `trace-posted`) does not count. The line is absent when the count is 0.

## The spans of the report

`--otlp` and `--otlp-file <path>` turn the event log of the window into OpenTelemetry spans. They print one line and no report. They read the log only, so they work beside a live director and need no restart of it. They start nothing and take no lock.

- `pnpm contribute --report --since 1h --otlp` sends the spans to the collector of this machine at `127.0.0.1:4318`. The address is fixed. The code refuses each address that is not loopback, follows no redirect and uses no proxy. A request holds at most 500 spans.
- `pnpm contribute --report --since 1h --otlp-file spans.jsonl` writes the same requests to a new file, one on each line. The path starts at the current folder. A file that exists is never written over.
- The exit code is 1 when the log is missing, the collector does not answer or refuses, or the file cannot be written. The line says how many batches were sent before the problem.
- The flags need `--report`. Use one of them, and not with `--json`. The window flags are the same as for the report.
- The collector that `pnpm setup-otel` installs drops each span under 100 ms that is no error. The file holds every span.
- A trace that touches the window is whole, also its part before the window. The reader looks back 3 hours before the window, so an older part of a long run is absent.
- The ids come from a hash. The trace id of a run is the first 16 bytes of `sha256("run:" + runId)`, and the id of its root is the first 8 bytes of `sha256("root:" + runId)`. So a run keeps one trace when the director restarts, and a second send gives the same ids. The collector file then holds the span twice.

The traces:

- `run <state>`: one trace for each run. Under the root are `claim`, `prepare` and `turn` (one for each `op-times` event, with its steps), `session turn`, `recover`, `gate-remote` and `tail`. A `gate <name>` is under its turn. The tail runs after the slot is free, so it can end after the root.
- `heavy <kind>`: a job of the heavy queue, with `heavy-wait-turn` for the wait and `exec <program>` for the work. It is under the smallest gate or operation that holds it. A job of no run is a trace of its own.
- `director start`: from the restart to the first claim, with `boot`, `claims-held`, `slots-open`, `held-items`, `recover` and `walk`. The walk is the time from the end of the recovery to the first claim.
- `housekeeping`, `pool make`, `pool refresh` and `ready order`: one trace for each pass.
- A run or a start with no end has its children and no root. The printed line counts these traces. A heavy job with no end is left out.
- `loop-tick` and `loop-claim`: a tick and a claim walk of 1 second or more, with their steps. The start also holds each GitHub and git call of 20 ms or more, under its kind.
- A log of an older runner holds no start time of a step. Such a step is placed after the step before it, and it has the attribute `approx`. Its length is exact and its place is not. `ze-factory/docs/runner/live-spans.md` names the events with a start time.
- A trace that the director sent live is left out, and the printed line counts it. `--otlp-all` takes it too.
- A `result-wait` that starts before the end of the operation before it is left out, because that operation read the same result file.

What a span holds:

- The attributes are a closed list: `issue`, `slot`, `run.id`, `state`, `harness`, `model`, `gate`, `group`, `kind`, `program`, `status`, `outcome`, `lane`, `ahead`, `rounds`, `gate.rounds`, `restart`, `tick`, `slots.busy`, `slots.free`, `loop.lag_ms`, `children`, `heavy.waiting`, `error.type` and `approx`. A value must have the form of its name, or it is left out.
- `run.id` holds the login and the machine name, as in the log. Read the file before you give it to another person.
- A command gives its program from a closed list, for example `pnpm nx`. Its arguments and paths are left out. The texts `cause`, `reason`, `summary`, `why` and `text` never get into a span. An error has a status code and no message.

The code is `ze-factory/domain/run-report/src/otlp-spans.ts`, `ze-factory/adapters/telemetry/src/otlp-send.ts` and `ze-factory/apps/cli/src/report-spans.ts`. The ids and the attributes are in `ze-factory/contracts/model/src` (OTI and OTA). The proofs are OTT, OTS, OTH, OTR, OTD, OTW and OTJ in `ze-factory/domain/run-report/test`, OTX in `ze-factory/adapters/telemetry/test/otlp-send.spec.ts`, and RSP in `ze-factory/apps/cli/test/report-spans.spec.ts`.

## Scenarios

| Step | Scenario                                       | Kind | End state                       |
| ---- | ---------------------------------------------- | ---- | ------------------------------- |
| E11  | crash after the event, before the slot is free | X    | one row in the report           |
| E12  | `run-ended` with no run id                     | I    | counted in `unreadable`         |
| E12  | late usage fill                                | V    | the tokens of the fill          |
| E12  | trace note not posted                          | X    | the line `traces not posted: n` |
