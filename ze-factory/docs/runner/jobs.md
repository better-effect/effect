# Runner: jobs and the sweep log

Package: `ze-factory/domain/jobs`. It does the job lease, the team state and the sweep log.

## The start of a job

- The flag `--jobs <name,name>` of `pnpm contribute` also runs the single-job slots, `sweep`, `watch`, `polish` and `heal`, beside the worker slots (`ze-factory/apps/cli/src/cli-usage.ts`). A job order comes only from the runner, so a pass that a person starts by hand in a session has no `inputs/team-state.json`. The task files of the four jobs tell that person to start the job with the flag, and stop.

## The team state of a job order

The runner reads the team state before it writes a job order, and it writes it to `inputs/team-state.json` of the run folder. The file holds the state file of the machine, the last events, the output of `worker-report` and `otel-report` for 120 minutes, and the start, end and lease lines of the sweep log of the last 24 hours. A job session reads that file and runs no report and no read of the sweep log.

- The runner makes the report of the worker with `telemetry:workers`. Its rows hold the slots and the runs of this machine, with the verdicts of each run, for example `UNPUSHED`, `UNCOMMITTED`, `DIED`, `HUNG-TOOL` and `HUNG-MODEL`. A row also holds the worktree, the files and the next step of its run. The runner runs the report again for the file of each job order.
- The runner reads the sweep log and keeps the start and end lines of each runner, and the lease lines of the sweep, the heal and the polish job. A runner with a start line and no end line is live.
- A job pass posts a trace on the issue of its lease when it ends. The trace holds the job name as its stage and `round=none`.
- A pass that does not complete posts its own trace.
- The completed passes of one job keep one trace comment for each start of the runner. The first completed pass posts it. Each later completed pass edits it.
- The first line and the `steps` line of that comment hold the newest pass. The line `passes: <count> tokens=<sum> cost=<sum>` holds the totals of the completed passes of the job since the start.
- The cost has 4 decimals. A total is `unknown` while one of its passes has no figure.
- The runner keeps the comment id and the totals in memory. A restart of the runner posts a new comment and starts the totals again.
- An edit that fails goes to the log as the event `job-trace-edit-failed`. The pass still ends. The next edit holds the totals of that pass.
- The late usage fill of a pass edits the same comment. It keeps the `passes` line right.
- The code is `ze-factory/domain/jobs/src/job-trace.ts` and `ze-factory/domain/jobs/src/job-trace-totals.ts`.
- The start lines name the machine of each slot.

## The beat of the start comment

- The runner keeps one live record on GitHub: its `CONTRIBUTE START` comment on the sweep log.
- One beat of the runner edits that comment every 4 minutes (`BEAT_EVERY_MS`). It is one edit for the whole runner, not one for each slot.
- The beat adds `beat=<UTC ISO time>` to the first line. It keeps every other field of the first line.
- The body holds one `SLOT` line for each slot, for the workers and for the jobs.
- A slot `works` when it holds a claim. It `waits-heavy` when a gate or a prepare step waits in the heavy queue. It `starts` while its session starts. It is `not-started` when its session did not start, needs a person or is lost. A job slot is `job`. A slot that the runner retires is `retired`. Any other slot is `idle`.
- `since=` is the time of the claim, of the entry to the heavy queue, of the start try, or of the first pass with no claim. An idle slot with no idle pass yet keeps the `since=` of the last beat.
- An idle slot counts the skips of its newest pass over the pick list, for each code. When that pass ended with a claim, the slot shows `skips=none`. `ze-factory/docs/runner/claims.md` gives the code of each skip.
- An edit that fails goes to the log as the event `start-beat-failed`. The next beat tries again. No run fails, and no slot stops.
- The runner does not edit the comment after its end line. The comment keeps its last beat.
- A new start of the runner posts a new start comment. The old comment keeps its last beat, and a crash end line closes it.
- Sample: `SLOT mbp-worker-2 state=idle since=2026-12-21T09:20:00Z item=none runs=1 skips=live-claim:2,vendor-rule:3`.
