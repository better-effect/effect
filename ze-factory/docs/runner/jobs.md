# Runner: jobs and the sweep log

Package: `ze-factory/domain/jobs`. It does the job lease, the team state and the sweep log.

## The team state of a job order

The runner reads the team state before it writes a job order, and it writes it to `inputs/team-state.json` of the run folder. The file holds the state file of the machine, the last events, the output of `worker-report` and `otel-report` for 120 minutes, and the start, end and lease lines of the sweep log of the last 24 hours. A job session reads that file and runs no report and no read of the sweep log.

- The runner makes the report of the worker with `telemetry:workers`. Its rows hold the slots and the runs of this machine, with the verdicts of each run, for example `UNPUSHED`, `UNCOMMITTED`, `DIED`, `HUNG-TOOL` and `HUNG-MODEL`. A row also holds the worktree, the files and the next step of its run. The runner runs the report again for the file of each job order.
- The runner reads the sweep log and keeps the start and end lines of each runner, and the lease lines of the sweep, the heal and the polish job. A runner with a start line and no end line is live.
- A job pass posts a trace on the issue of its lease when it ends. The trace holds the job name as its stage and `round=none`.
- The start lines name the machine of each slot.
