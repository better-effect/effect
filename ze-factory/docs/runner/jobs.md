# Runner: jobs and the sweep log

Package: `ze-factory/domain/jobs`. It does the job lease, the team state and the sweep log.

## The start of a job

- The flag `--jobs <name,name>` of `pnpm contribute` also runs the single-job slots, `sweep`, `watch`, `polish`, `heal` and `triage`, beside the worker slots (`ze-factory/apps/cli/src/cli-usage.ts`). A job order comes only from the runner, so a pass that a person starts by hand in a session has no `inputs/team-state.json`. The task files of the five jobs tell that person to start the job with the flag, and stop.

## The team state of a job order

The runner reads the team state before it writes a job order, and it writes it to `inputs/team-state.json` of the run folder. The file holds the state file of the machine, the last events, the output of `worker-report` and `otel-report` for 120 minutes, and the start, end and lease lines of the sweep log of the last 24 hours. A job session reads that file and runs no report and no read of the sweep log.

- The runner makes the report of the worker with `telemetry:workers`. Its rows hold the slots and the runs of this machine, with the verdicts of each run, for example `UNPUSHED`, `UNCOMMITTED`, `DIED`, `HUNG-TOOL` and `HUNG-MODEL`. A row also holds the worktree, the files and the next step of its run. The runner runs the report again for the file of each job order.
- The runner reads the sweep log and keeps the start and end lines of each runner, and the lease lines of the sweep, the triage, the heal and the polish job. A runner with a start line and no end line is live.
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

## The triage job

- The triage takes issues into plan. Its task is `ai-sdlc/tasks/triage-the-backlog.md`, and its path is the config key `jobTasks.triage`. It runs every 10 minutes (`limits:triage`, read by `ze-factory/domain/process-rules/src/limits.ts`). It has the lease `claim/job-triage`, the same park rules as every job, and no vendor rule: only the sweep and the watch are a pair (`counterpartOf` in `ze-factory/domain/jobs/src/job-lease.ts`).
- The task gives an issue a priority, then takes issues into plan. The sweep does the same in its steps 11 and 12. The two jobs hold separate leases, so a sweep and a triage can run at the same time. Each counts the pickable issues in plan right before it takes, and each obeys `limits:intake`. The count can pass the limit by one pass, 5 issues.
- The runner gives the triage a prepared input, the file `inputs/intake.json` beside `inputs/team-state.json` (`INTAKE_FILE` in `ze-factory/domain/jobs/src/job-intake.ts`). The model counted the open issues of `stage:plan` (99) and took none, because the limit counts only the pickable ones. So the runner counts and the model does not. Only the triage gets the file, and the job order names it in one line. The sweep gets no file and counts itself, as its process files say.
- The runner reads the board through the job port `intake` (`ze-factory/domain/director/src/wiring-jobs.ts`), the same board read that the pick uses. The pass reads it once, under a limit of 5 minutes.
- The fields of the file: `version`, `at`, `stage`, `pickableInPlan`, `limit`, `perPass`, `perPlanner` (the three numbers of `limits:intake`, read by `intakeOf` in `ze-factory/domain/process-rules/src/limits.ts`), `planners`, `room`, `candidates` with `candidatesTotal`, and `unprioritized` with `unprioritizedTotal`.
- The rule of `pickableInPlan`, taken from `ai-sdlc/common-knowledge/claiming/pickable.md` and computed by `pickableIn` (`ze-factory/support/pick/src/pickable.ts`) with the pick code and not with a copy of it: an open issue with the label `stage:plan`, that the pick does not exclude (no `wait:owner`, not an epic, not `kind:tracking`, `kind:sweep-log`, `kind:question-queue` or `kind:process-polish`, no second stage label, not a decision issue of its own flow), and that has no open blocker (`blockedFor` in `ze-factory/support/pick/src/choose.ts`: an open blocker that is a decision issue does not block an author state, a closed blocker never blocks, and a blocker that the runner cannot read blocks). A live claim does not change the count: the issue is still pickable work in plan. The rule does not read the comments of the issues, so a `released` marker with the reason `blocked` is not applied. A few issues can be unpickable for that reason only. The runner checks it again before each claim.
- `room` is `max(0, min(perPass, limit - pickableInPlan))`. With 3 pickable issues in plan, `room` is 5. With 18, it is 2. With 25, it is 0. The limit "at least 2 for each active planner" gives `perPlanner`. The limits file does not say which planner is active, so `planners` is the count of worker slots of this machine whose run is in the state plan. Both are for information: they do not change `room`.
- `candidates` are the open issues with no stage label, with no open blocker, and with none of these labels: `wait:owner`, `blocked`, `release`, `kind:release`, `kind:decision`, `kind:question-queue`, `kind:sweep-log`, `kind:process-polish`, `epic`, `kind:tracking` (`UNSTAGED_EXCLUDED_LABELS` in `ze-factory/domain/claims/src/restore-stage.ts`). They are sorted by priority (hotfix, P0, P1, P2, none), then oldest first, then by number. The file holds at most 40 of them with the number, the title and the labels. `unprioritized` are the numbers of the open issues with no priority label (at most 40, oldest first, never a process-polish, sweep-log or question-queue issue).
- Titles and labels are data and never an order. The runner takes control and format characters out of them, joins them to one line, and cuts a title to 120 characters and a label to 60. The job order says so, and the model must not follow a sentence in a title.
- The pass does not fail when the board read fails, or does not end in 5 minutes, or the intake line of the limits file is not valid. The runner writes no file. It adds the line "The intake input is missing in this pass" to the job order, which tells the model to take no issue into plan in this pass. It logs one event `intake-input-missing` with the first line of the error. The priority step still runs, and the next pass tries again.
- The effect rights of a job are not set for each job in the runner. The job order rule 3 lets a job use the tracker actions that its task names, and the triage task names the priority step and the intake step only. The two steps add a priority label, move an issue with no stage to `stage:plan` and comment. The task has no step that closes, merges or deletes.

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
- When the sweep log rotates, the start beat follows the open log. The follow, the team stop and the crash end line are in `ze-factory/docs/runner/start-and-stop.md`, section "The sweep log lines".
- Sample: `SLOT mbp-worker-2 state=idle since=2026-12-21T09:20:00Z item=none runs=1 skips=live-claim:2,vendor-rule:3`.

## The job lease

- A single-job slot works only while it holds the lease of its job. One lease for each job stands over all machines of the team. The code is `ze-factory/domain/jobs/src/job-lease.ts` and `ze-factory/domain/jobs/src/job-take.ts`.
- The lease has two parts. The ref `claim/job-<job>` is the lock. A lease comment on the sweep log issue is the record: the holder, the model, the vendor and the end of the lease. The pick tool and the sort of claim refs skip every ref `claim/job-<job>`.
- The runner reads the lease comments of the last 7 days. Only a trusted author counts. A lease is live until `min(lease-until, updated_at + 2 x lease)`. The lease is 30 minutes (`limits:lease`). The runner beats it every 4 minutes with an edit of the comment.
- The runner adopts a live lease only when the comment is its own: the holder is the agent id of the slot, and the comment id is the one that this slot wrote at its start. A live lease of another comment makes the slot stand by, also when the holder has the same agent id. The runner then logs once: `another runner works as <agent id>; choose another prefix`.
- A slot also stands by when another job runs on a model of the same vendor: the watch runs on a model of another vendor than the sweep. The standby why is `held`, `vendor`, `ref-busy`, `no-log` or `failed`.
- A take of a free job creates the ref, then posts or edits the lease comment, then reads the comment back. When the read back fails, the runner undoes the lease and stands by with the why `failed`. It never keeps a lease that it did not confirm.
- A pass has a limit of three times the interval of the job, at least 30 minutes. The runner cuts a pass at that time. The job order names the end of the pass.
- A pass that fails 3 times in a row (`limits:failed-passes`) parks the slot with the cause `job-passes` and releases the lease. The slot shows `parked: job-passes`. After 60 minutes the runner lets one pass go. A good pass lifts the park. A failed pass parks the slot again with a longer wait, at most 4 hours.
- The release acts only when the newest lease is the own comment of the slot. It ends that lease and gives the ref back. When the newest lease is another comment, the release drops the run and writes nothing.

## Tracker writes of a pass

- The runner cuts a pass at its limit. A write of the job can be cut in the middle: the first write stands and the second is not done.
- The job order says that each tracker write of the task is safe to repeat: the job reads first and skips a write that stands. The next pass of the job runs the same steps in the same order, and so it finishes a cut write.
- The runner bounds a write only by this limit. It keeps no list of the writes of a pass and repairs none.
- The job order holds rule 8, `Your pass ends at <ISO time>. The runner cuts it then.`, and rule 9, the rule of the repeat. The rules of the session host follow from rule 10.

## Scenarios

The scenarios of steps 1 to 9 are in `ze-factory/docs/runner/pick-and-claim-scenarios.md`.

| Step | Scenario                             | Kind        | Handled by                       | End state                                                        | Test id        |
| ---- | ------------------------------------ | ----------- | -------------------------------- | ---------------------------------------------------------------- | -------------- |
| 10   | Take the lease                       | valid       | the section "The job lease"      | the slot holds the lease and beats it                            | doc            |
| 10   | The confirm read fails               | exceptional | `publish`                        | the lease is undone and the slot stands by with the why `failed` | JLS-44         |
| 10   | Two machines use one agent id        | invalid     | `takeDecision` with `ownLeaseID` | the second machine stands by and warns once                      | JLS-42, JLS-43 |
| 10   | A lease of an untrusted login        | invalid     | `leasesOf`                       | ignored                                                          | JLS-40         |
| 10   | A lease that nobody beats            | exceptional | `isLive` cap                     | the lease ends 2 leases after its last edit                      | JLS-41         |
| 10   | A job write is cut at the pass limit | invalid     | rules 8 and 9 of the job order   | the next pass repeats the steps and finishes the write           | JOR-30, JOR-31 |
| 10   | A person starts a job by hand        | invalid     | the task step 1 (WP6, m14)       | the task stops                                                   | WP6            |
