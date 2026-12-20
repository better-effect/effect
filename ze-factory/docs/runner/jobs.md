# Runner: jobs and the sweep log

Package: `ze-factory/domain/jobs`. It does the job lease, the team state and the sweep log.

## The team state of a job order

The runner reads the team state before it writes a job order, and it writes it to `inputs/team-state.json` of the run folder. The file holds the state file of the machine, the last events, the output of `worker-report` and `otel-report` for 120 minutes, and the start, end and lease lines of the sweep log of the last 24 hours. A job session reads that file and runs no report and no read of the sweep log. The process files named these reads before. The text of those steps follows.

- Read the slots and the runs of this machine in the team state file of your job order. Read the verdicts of the sessions with `telemetry:workers`.
- Read the start and end lines of each runner on the sweep log. A runner with a start line and no end line is live.
- Name the machine, the slot and the time of its last beat in the sweep note. The start lines of the runners on the sweep log name the machine of each slot.
- Check that the sweep log holds a live lease of the sweep job, of the heal job and of the polish job.
- A row of `telemetry:workers` holds `UNPUSHED` or `UNCOMMITTED`.
- Read the row with `telemetry:workers` and `--issue <n>`. It gives the worktree, the files and the next step.
