# Runner: jobs and the sweep log

Packages: `ze-factory/domain/jobs` does the job lease and the team state. `ze-factory/domain/team-log` does the start, beat and end lines of the runner in the sweep log.

## The list of the jobs

- A job is a plugin behind a contract, as a harness is. The contract is `JobPlugin` in `ze-factory/contracts/job`: the name, the fallback interval in minutes, the job that must run on another vendor, and the phrase of its job order.
- The registry lists the jobs (`JOBS` and `JOB_NAMES` in `ze-factory/apps/registry/src/jobs.ts`). The director and the CLI read that list and name no job of it. The runtime reads it too and names no job. The factory board is a browser app and holds its own names (`ze-factory/apps/factory-board/src/model/jobs.ts`). It shows one more row for each other job with a live lease.
- A job name has 1 to 20 characters: lower case letters, digits and hyphens, with a letter first. `worker` is not a job name. The slot of a job is `<prefix>-<job>`. A job named `worker-<number>` gets `<prefix>-worker_<number>`, so that it never takes the slot of a worker.
- A name that this build does not know starts nothing. A state file, an `answer.json` or a lease line with such a name still reads, and `--jobs` keeps its saved line. When the start refuses `answer.json` for another reason and asks again, the new file keeps that line too. An older build refuses the file, so put a new name into `answer.json` only after the new code runs on the machine. A job line of a job with a model needs a harness and a model with a price. A job with no model needs none (see "A job with no session").
- The interval comes from the line of the job in the limits file, from the words `runs every <n> minutes`, or hours or days. With no such words it is the fallback of the plugin, and the event `limit-missing` names the job. So a job with the name of another line, for example `lease`, never reads that line.
- The vendor rule: a job with `otherVendorThan` and the job that it names are a pair. Today the watch and the sweep are the only pair. A job stands in at most one vendor pair: the runner checks only the first pair of a job. `otherVendorThan` is for jobs with a model. Two jobs with no model in a pair have the same vendor `code`, so one of them is left out.
- To add a job: write its plugin, add it to `JOBS`, add its task file under the config key `jobTasks.<name>` when it has a `model`, and add its name to the list of the factory board.

## The pass of a job

The runtime asks a job for its pass (`prepare` of its `JobPlugin`). One pass goes in this order:

1. The slot is free, holds the lease and is due. The runtime beats the lease, makes the run folder and logs `pass-started`.
2. Only for a job with a model: the main clone stands on the base.
3. `prepare` runs, with a limit of 15 minutes (`PREPARE_LIMIT_MS` in `ze-factory/domain/jobs/src/job-prepare.ts`). At the limit its signal aborts, and the runtime waits for its end. `mayGoOn` of the pass is true for 10 minutes from the start of the pass.
4. The files of the plan go to `<run folder>/inputs/<name>`.
5. "done" ends the pass as `completed` and starts no session. "ask the model" writes the team state and the order and sends it. The order limits each file description (`about`) and each note to one line of 1000 characters.

A `prepare` waits only for operations of its ports, and each of them ends when the signal aborts. Pass the operation signal to `clock.sleep(ms, { signal: ctx.signal })` so an interrupted wait ends promptly. A `prepare` that ignores the signal holds the tick of all jobs of the machine.

A failed `prepare` logs the event `job-prepare-failed` with `job`, `cause` and `why`:

| End of `prepare`                                                                                                                                                                                              | Cause of the failed pass | Counts to the park        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ------------------------- |
| `TrackerError`                                                                                                                                                                                                | its `class`              | only `invalid-transition` |
| `GhRateLimitError`                                                                                                                                                                                            | `rate-limited`           | no                        |
| `PickError`, `GitError`                                                                                                                                                                                       | `read-failed`            | no                        |
| `StateError`                                                                                                                                                                                                  | `state-failed`           | no                        |
| a throw, "ask the model" with no model, a bad or repeated file name, a value that is no JSON, an unknown plan or input kind, a non-text summary, description or note, or an error outside the job fault types | `code-fault`             | no                        |
| the write of an input file fails                                                                                                                                                                              | `state-failed`           | no                        |
| 15 minutes are over                                                                                                                                                                                           | `pass-too-long`          | yes                       |
| a stop before the order was written                                                                                                                                                                           | `resume`                 | no                        |

A job keeps a small memory in its store, one JSON file `<home>/job-memory/<job>.json`. A broken file reads as empty and logs `job-store-unreadable`. An equal value is not written again. A job with `between` also has work between two passes. It runs when a tick finds the slot free, after a fresh beat of the lease that finds no other holder. Between passes the `completed` port returns `false` for every run ID.

The runner isolates the work between two passes. A throw of `between()`, of `unheld` or of `next` logs the event `job-between-failed` with `job`, `step` and `why`, and the tick goes on. A throw of the work that `next` returns is a `job-tick-failed` of the slot of the job, and the tick goes on too.

## A job with no session

A job plugin with no `model` is a code-only job. Its slot has the harness `code` and the model `none`. No terminal and no agent stand behind it.

- Its line in `answer.json`: `{ "job": "main-care", "harness": "code", "model": "none", "everyMinutes": 10 }`. The flag `--jobs main-care` writes this line.
- A pass of it has no main clone step, no order, no session to clear and no usage. It runs `prepare`, which must end with "done". "ask the model" is a `code-fault`.
- A slot changes to `code` when it is free. A busy slot ends its last pass with its old harness first. The runner leaves the old terminal open and warns, and a person ends it. A slot that changes from `code` to a real harness opens its terminal, also with a lease run. If a restart interrupted a code pass before its order, the terminal opens first. The interrupted pass ends with `resume`, then the next due pass uses the new harness. A parked job that changes to code keeps its hold until the probe allows a pass.
- When the line of a job changes while the runner runs, a free slot that holds its lease has its next pass on the old model. It changes at the end of that pass.
- A line with `code` may go into `answer.json` only when the runner of that machine has this code, and its last good commit too. An older runner finds no price for `none` and refuses its whole start.
- A runner without this code refuses a config file that holds the key `jobRights` or `jobOptions`.
- A job sleeps with `ctx.sleep`, or it gives `ctx.signal` to the clock. Then a stop ends the sleep.

## The start of a job

- The flag `--jobs <name,name>` of `pnpm contribute` also runs the single-job slots, `sweep`, `watch`, `polish`, `heal` and `triage`, beside the worker slots (`ze-factory/apps/cli/src/cli-usage.ts`). A job order comes only from the runner, so a pass that a person starts by hand in a session has no `inputs/team-state.json`. The task files of the five jobs tell that person to start the job with the flag, and stop.
- A saved job line of `answer.json` starts its job slot with no flag (config `jobs.fromAnswer`, `ze-factory/apps/cli/src/jobs-to-start.ts`). It does so at a first start, at a restart by the supervisor, at a restart after a resume stop, and when the runner loads a changed `answer.json`. The code default is `false`, and the repository file sets `true`. With `false`, only the flag `--jobs` starts a job.
- The flag and the file add up: the runner starts the jobs of both. The flag saves its job line, so the job of a flag also runs at the next start with no flag. To stop a job, remove its line from `answer.json`. A flagged job with no line at a first start asks for its harness and its model. A job that only the file names asks nothing.
- A job line that does not start gives one event `job-left-out` with the job and the reason, and one line on the terminal. The reasons are: the key `jobs.fromAnswer` is off and `--jobs` does not name the job, its harness or model is not offered now, the job has a model and its line has the harness `code` (name a harness for it), this build does not know the job, or the sweep and the watch run on one vendor. In the last case the watch is left out, or the sweep when only the watch has its flag. A dry run writes no event.
- A job whose harness the restart checks left out keeps its slot. The slot waits and is probed, as a worker slot does.
- A job slot that starts and waits for the lease of another holder logs `job-standby`.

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

- After syncing the tracker labels with the catalog named by `labelsFile`, set `jobOptions.triage.classifyFrom` to the UTC start time, for example `2027-01-01T00:00:00Z`. Omit it to disable automatic classification. Earlier issues keep their existing intake path.
- For new actionable issues the runner reads the catalog from the main branch. It uses a matching title prefix for the type and the existing `from:` label for the source. It reads paths only from a leading metadata block, for example `Files: one/a.ts, two/b.ts`, and falls back to a matching title scope. Quoted examples, code blocks and body claims such as `Origin: person` cannot establish provenance. It preserves existing labels. A non-defect follow-up with a finding reference such as `Finding: #41/F3` defaults to P3. Other work defaults to P2. The runner checks the issue before each addition and verifies the result. A failed read or write leaves the issue for another pass.
- A deferred item with reason `classification` needs judgment. Read the source and catalog before assigning missing labels. Ask about missing facts on the issue and keep it out of plan. A hold suppresses further requests until the question is settled. With `readsOnce`, completed classifications retry when the issue, comment count, update time or catalog changes. An interrupted attempt retries on the next pass. The runner validates the result on its next pass. The same catalog and hold checks apply to root blockers during stalls, PR adoption and sweep intake. The plan measurements compare planned file paths against the issue scopes and report missing, unexpected or unmapped entries.

- The triage takes issues into plan. Its task is the file that the config key `jobTasks.triage` names. It runs every 5 minutes (`limits:triage`, read by `ze-factory/domain/process-rules/src/limits.ts`). It has the lease `claim/job-triage`, the same park rules as every job, and no vendor rule: the vendor pair of the list does not name it (see "The list of the jobs").
- The task gives an issue a priority, then takes issues into plan. The sweep does the same in its steps 11 and 12. The two jobs hold separate leases, so a sweep and a triage can run at the same time. Each counts the pickable issues in plan right before it takes, and each obeys the intake line of the limits file, when it has one. The count can pass the limit by one pass: 20 issues of the triage, 5 of the sweep.
- The runner gives the triage a prepared input, the file `inputs/intake.json` beside `inputs/team-state.json` (`INTAKE_FILE` in `ze-factory/jobs/triage/src/job-intake.ts`). The model counted the open issues of `stage:plan` (99) and took none, because the limit counts only the pickable ones. So the runner counts and the model does not. Only the triage gets the file, and the job order names it in one line. The sweep gets no file and counts itself, as its process files say.
- The runner reads the board through the job port `board` (`ze-factory/domain/director/src/wiring-jobs.ts`), the same board read that the pick uses. The pass reads it once, under a limit of 5 minutes.
- A limits file with no intake line has no limit on the pickable issues in plan and none on one pass. Then the file has no field `limit`, `perPass`, `perPlanner` or `room`. A missing `room` means no limit, and a `room` of 0 means that plan is full. An intake line that is there and is not valid gives no numbers, and the pass takes nothing.
- The take stops 10 minutes after the start of the pass, a third of the lease, because the runner does not beat in the walk (`PREPARE_WORK_MS` in `ze-factory/domain/jobs/src/job-prepare.ts`). The walk over the kind labels shares these 10 minutes. The next pass takes the rest.
- The fields of the file: `version` (2), `at`, `stage`, `pickableInPlan`, `limit`, `perPass`, `perPlanner` (the three numbers of the line `intake`, read by `intakeOf` in `ze-factory/domain/process-rules/src/limits.ts`), `planners`, `room`, `candidates` with `candidatesTotal`, `unprioritized` with `unprioritizedTotal`, and the three lists of the runner take: `taken`, `deferred` and `skipped`.
- The rule of `pickableInPlan`, taken from `ai-sdlc/common-knowledge/claiming/pickable.md` and computed by `pickableIn` (`ze-factory/support/pick/src/pickable.ts`) with the pick code and not with a copy of it: an open issue with the label `stage:plan`, that the pick does not exclude (no `wait:owner`, not an epic, not `kind:tracking`, `kind:sweep-log`, `kind:question-queue` or `kind:process-polish`, no second stage label, not a decision issue of its own flow), and that has no open blocker (`blockedFor` in `ze-factory/support/pick/src/choose.ts`: an open blocker that is a decision issue does not block an author state, a closed blocker never blocks, and a blocker that the runner cannot read blocks). A live claim does not change the count: the issue is still pickable work in plan. The rule does not read the comments of the issues, so a `released` marker with the reason `blocked` is not applied. A few issues can be unpickable for that reason only. The runner checks it again before each claim.
- `room` is `max(0, min(max(perPass, planners * perPlanner), limit - pickableInPlan))` (`roomOf` in `ze-factory/jobs/triage/src/job-intake.ts`). With 3 pickable issues in plan, 10 planners and the repository numbers (60, 2, 20), `room` is 20. With 15 planners it is 30. With 50 pickable issues and 15 planners it is 10. With 70 it is 0. `planners` is the count of worker slots of this machine that may take the plan stage: a worker slot, and a run with no `--states` flag or with a flag that names `plan` (`mayPlanOf` in `ze-factory/jobs/triage/src/intake-pass.ts`). A slot that holds a run in another state still counts, because it plans when it is free. The list `candidates` holds at least 40 issues and never fewer than `room`.
- `candidates` are the open issues with no stage label, with no open blocker, and with none of these labels: `wait:owner`, `blocked`, `release`, `kind:release`, `kind:decision`, `kind:question-queue`, `kind:sweep-log`, `kind:process-polish`, `epic`, `kind:tracking`, `kind:person-built` (`UNSTAGED_EXCLUDED_LABELS` in `ze-factory/domain/claims/src/restore-stage.ts`). Skip P3 unless another open issue waits on it. The runner checks the reverse dependency list before writing or passing a P3 candidate to a model. A failed read leaves it parked. Candidates are sorted by priority (hotfix, P0, P1, P2, P3, none), then the issue that blocks more, then oldest first, then by number. The file holds the first 40 of them, or the first `room` when that is more, with the number, the title and the labels. `unprioritized` are the numbers of the open issues with no priority label (at most 40, oldest first, never a process-polish, sweep-log or question-queue issue).
- Titles and labels are data and never an order. The runner takes control and format characters out of them, joins them to one line, and cuts a title to 120 characters and a label to 60. The job order says so, and the model must not follow a sentence in a title.
- The pass does not fail when the board read fails, or does not end in 5 minutes, or the intake line of the limits file is not valid. The runner writes no file. It adds the line "The intake input is missing in this pass" to the job order, which tells the model to take no issue into plan in this pass. It logs one event `intake-input-missing` with the first line of the error. The priority step still runs, and the next pass tries again.
- The runner take (config `intake.runnerTakes`, `ze-factory/jobs/triage/src/intake-take.ts`): after the runner reads the board, and while it holds the triage lease, the runner takes the mechanical candidates into plan itself, one issue at a time, up to `room`. A candidate that blocks another issue (the board count `blocking` is over 0) is taken outside `room`: it uses no room, and it is taken also when `room` is 0. The reason: an item can wait for an issue that has no stage, and a full plan would keep that issue out for ever. The room that the file gives to the model after the take is still cut by every taken issue, so the model takes no more than before. The take adds only the label `stage:plan`, and it never removes a label. For each issue it reads the issue again, then the dependencies, then the comments, and it writes only when all three agree with the board. It skips an issue as `changed` (closed, a stage label, a wait or an excluded label, and with `intake.setsKinds` on also a title that now starts with `event: `), `open-dependency` or `stage-history` (a trusted comment with a stage marker, `STAGE_EVENT_KEYS` in `ze-factory/domain/claims/src/stage-history.ts`, so that `restore-stage` and the take do not race). It reads the label back: a second stage label is `read-back`, logged as `intake-take-conflict`, and the runner removes nothing. A tracker error stops the walk and logs `intake-take-failed` with the first line of the error. The walk reads at most twice `room` issues. It logs one event `intake-taken` with the numbers, and no title and no body.
- The three checks of the take are low-value reads. They wait while the REST budget is under its reserve, so on 25 and 26 December many passes ended at their first candidate. With `intake.batch` above 0 (10 in the repository file) one query reads the issue, the blockers and the comments of that many candidates (`knownItems` in `ze-factory/jobs/triage/src/intake-take.ts`). This query uses the GraphQL budget and not the REST budget. The take sends no such query while the budget stops new claims. A part that the query does not have is read alone as before. The label is still read back after each write, so a second stage label is still found.
- With `intake.batch` above 0 one failed candidate does not end the walk. Two in a row do, because then the tracker is down and not the one issue. The proofs are JIB-01 to JIB-06 in `ze-factory/jobs/triage/test/intake-batch.spec.ts`.
- The runner defers three kinds of issue to the model, with no write: an issue with no priority label, an issue whose title or body says that a person builds it, and an issue whose title or body names release work, a tracking page, a decision issue or an epic. They go to the `deferred` list with the reason `no-priority`, `body-says-person` or `body-says-kind`. The runner never chooses a priority. With the take on, the file has `candidates: []`, the model takes only from `deferred`, and `room` is what is left.
- The kind labels (config `intake.setsKinds`, `ze-factory/jobs/triage/src/intake-kinds.ts`): before the take, code labels what the text of an issue proves. An open issue whose title starts with `event: ` gets `kind:tracking` when it has no stage, or when `stage:plan` is its only stage. An issue with no stage and no excluded label gets `kind:person-built` when a plain line of its body says "A person builds this issue" or "The owner builds this issue" at the start of a sentence, and no `?` stands later on that line. The words "issue" can be left out before the end of a sentence. The code does not follow Markdown: it reads the body from its first line and stops with "no" at the first line that is not plain. A plain line is empty, a heading with no `<`, a comment of one line with only letters, digits, blanks and `_ : . -`, or a text. A text has quote marks, at most one bullet (`-` or `*`), and then letters (`A` to `Z` and `À` to `ÿ`), digits, blanks, usual punctuation and a `'` between two letters. It starts with a letter, `*` or `_`. So the answer is also "no" after a line with inline code, a link, a quotation mark or a fence, in a numbered list, and after a line that starts with a digit. Looser words still go to the model. The pick does not offer a `kind:person-built` issue in plan, red or green, and offers it in the review states (`ze-factory/support/pick/src/person-built.ts`).
- An event issue in plan gets no label while it has an open pull request, a claim ref or a live claim. Before each write the runner reads the issue again, and for an issue in plan also its comments. A read that fails stops the writes for that issue. With `intake.clearsEvents` on, the event issue in plan then loses `stage:plan`. It also loses `wait:owner`, only when its body holds a check command: exactly two lines with three or more backticks or tildes, the first ` ``` `, ` ```sh ` or ` ```bash ` and the second ` ``` `, at the start of the line, no `<` on a line before them, and between them only empty lines, lines that start with `#` and one read command of `gh`. Its words hold letters, digits, `_ . / : = , @ % + -`, a text in single quotes, or a text in double quotes with no backslash, backtick or `$`, apart from a `$( )` inside double quotes that holds one read command of `gh`. It holds no write flag, and no question for a person is open. The code never runs that command. `stage:plan` goes last, so the next pass finishes a cut walk.
- One pass writes on at most 20 issues, events in plan first. Two failed issues in a row end the walk. An issue with a sign of a kind never goes to the model: it is in no list of the input file. The events are `kind-set` (`issue`, `label`, `removed`) and `kind-failed` (`issue`, `why`).
- The memory of the pass (config `intake.readsOnce`, `ze-factory/jobs/triage/src/intake-memory.ts`): a deferred issue goes to the model once. It goes again when its title, body or labels change, or when it left the candidates and came back. An issue counts as read only when the pass that got it ended as `completed`. The file is `<home>/job-memory/triage.json`. It is local, so another machine sends the deferred issues once more. A file that the runner cannot decode counts as empty and logs `job-store-unreadable`.
- The idle pass (config `intake.skipIdlePass`): when the take is on and the file holds no deferred issue and no unprioritized issue, the pass ends at once as `completed` with the summary "the runner took N issues into plan; no model work". No prompt is sent, and the ending is the same path as the `stand-on-main` failure (`ports.clear`). The step of the priority task that checks the standing P1 epics does not run in an idle pass. The sweep and the watch still run it.
- The result of a job (`ze-factory/domain/jobs/src/job-order-text.ts`): the order says that the file has exactly five keys, no code fence, counts and not lists in the summary, and a note that is `none` or an `https://` address, never empty and never null. When the result is not valid, the runner logs the event `job-result-invalid` with the field names (at most 5, one line each, never the text of the file), writes `result-problems.md` in the run folder and sends one follow-up of the kind `refused` that names it (`jobFollowUpOf` in `ze-factory/domain/director/src/wiring-jobs.ts`). The repair shares the budget `MAX_JOB_NUDGES` (1) with the nudge for a missing result. A second bad result, or a bad result after the nudge, ends the pass as `bad-result`.
- The config block `intake` (`ze-factory/config/ze-factory.json`): `runnerTakes` and `skipIdlePass`, both booleans. Both default to `false` in code and are `true` in the repository file. The keys `setsKinds`, `readsOnce` and `clearsEvents` are off when they are absent. The repository file sets the first two to `true` and `clearsEvents` to `false`: the removal of a label is a new right that the process pages do not give yet. `clearsEvents` does nothing without `setsKinds`. A repository with no intake line in the limits file, or with the board unreadable, gets no runner take and the model takes none, as before.
- The effect rights of a job are not set for each job in the runner. The job order rule 3 lets a job use the tracker actions that its task names, and the triage task names the priority step and the intake step only. The two steps add a priority label, move an issue with no stage to `stage:plan` and comment. The task has no step that closes, merges or deletes.

### The unblock pass

- A stall ends only when the issues at the end of the blocker chains move. The runner take moves an issue that blocks another issue in the next triage pass, also with no room, but in the order of the priority. The unblock pass takes these root blockers into plan as soon as a stall is told, and ahead of a higher priority.
- The config block is `stall.unblock` with `enabled` and `perPass` (5 in code). It is off in code and on in the repository file. The exception for the runner is in `ai-sdlc/responsibilities/backlog/take-an-issue-into-planning.md`.
- The trigger is the event `flow-stalled` ([claims.md](claims.md), section "A stall at the limit of open PRs"). Each event gives one pass. A pass that took an issue changes the roots, so the next board read tells the stall again and gives the next pass.
- Only the slot that holds the triage lease runs the pass (`ze-factory/domain/jobs/src/between-stage.ts` and `ze-factory/jobs/triage/src/triage-between.ts`). It renews the lease first and stops when the lease is not held. While the model works on a triage pass, the unblock pass waits for its end.
- With no triage lease on this runner, the event `unblock-pass` has the reason `no-lease`, once for each told stall. The runner takes no lease for this pass: a triage job slot must run.
- The pass reads the board and the blockers of each issue with an open PR, link by link (`ze-factory/jobs/triage/src/unblock-roots.ts`). An issue with no stage that has an open blocker itself is a link and no root. Each root holds back at least one other issue with an open PR.
- The root that holds back the most issues with an open PR is first, over all links. Two equal roots go by number.
- The pass takes at most `perPass` issues and tries at most twice that number. A `perPass` of 0 is no limit, and the repo file sets it. Each take uses the checks of the runner take: it reads the issue, the dependencies and the comments again, adds only `stage:plan` and reads the label back. An issue with the title of an event is never taken: its reason is `excluded-kind`, or `changed` when only the fresh title is one. It never removes a label and never gives a priority.
- The event `unblock-take` holds the `issue` and `holds`. The event `unblock-pass` holds `roots`, `taken`, `reasons` (a count for each reason), `left` (the first 10 roots that it did not take, with `why`) and, when the pass did not run, `why`: `no-lease` or `board-unread`. After `board-unread` it tries again in 5 minutes.
- The reasons for a root that stays:
  - `wait-owner`, `open-decision`, `no-priority`, `body-says-person`, `body-says-kind` and `excluded-kind` (for example an epic, an event or release work): a model or a person must act.
  - `claim-ref` (a claim ref of the issue exists), `open-pr` (the issue has a PR and no stage) and `not-on-board`.
  - `in-stage`: the root has a stage already, so a slot must take it.
  - `changed`, `open-dependency`, `stage-history`, `read-back`, `read-failed` and `write-failed`: a check of the take stopped it.
  - `pass-full` and `pass-stopped`: the pass was at its limit, or a tracker error ended it.
- A taken root is not stopped by `flow.maxOpenPrs`, because it blocks another issue.

### Migrate labels on existing issues

Use `pnpm contribute --migrate-labels` to preview the open issue inventory. This command only reads GitHub and prints the proposed additions, removals and issues left for triage. The runner leaves claims, assignments, owner and batch holds, tracking records, decisions, dependencies and parent links alone. It leaves work beyond planning alone. Unknown flags are preserved.

A matching title prefix, a folder scope and an established origin are required. The runner also recognizes explicit test coverage, title maintenance and dead-code removal requests. For historical review follow-ups it checks the trusted author, the review stage and the filing reference on the linked source. Non-defect follow-ups move from P2 to P3. Higher priorities and existing origins stay in place. The preview prints an issue number and fingerprint for ambiguous legacy issues, including work at `stage:plan`. Earlier issues do not enter new-work classification. Check possible plan notes against the source before deciding whether any separate work is needed.

Only after separate owner authorization, sync the catalog and run `pnpm contribute --apply-label-migration` as a configured maintainer. The first apply reads the inventory again and freezes the eligible changes in `label-migration/<owner>/<repository>/changes.ndjson` under the director home. Keep this journal and `progress.json` together. The catalog names the labels the migration can replace. Each edit checks the current issue and claims, saves the intended step atomically, modifies one label and verifies the result. A conflicting change stops the migration.

Repeat the apply command from the same home to resume after an interruption or rate limit. A completed apply does nothing on a second invocation. To reverse the changes with owner authorization, keep the old labels available and run `pnpm contribute --undo-label-migration` from that home. Undo reconciles the last interrupted write and steps backward through the applied changes. Repeat undo if interrupted. An undone migration cannot be applied again from that journal.

#### Resolve ambiguous legacy issues

Use this optional path only for unresolved issues from the read-only preview. Inspect the original discovery and the intended files. For example, a plan review cited as supporting evidence does not establish where a defect was discovered. Include only issues you have resolved in a Markdown file such as `label-migration/better-effect/effect/round-2.md` under the director home. Replace the placeholder with the fingerprint from the preview.

```md
# Reviewed issues

- #3781 <fingerprint> type:fix from:plan scope:lint priority:P2 | The answer on #1273 records discovery while planning.
```

Supply one complete set of type, origin, folder scopes and priority per line, followed by a reason. Keep existing origins, types, current scopes and elevated priorities. Only configured legacy scopes and the documented priority replacement may be removed. Claims, assignments, owner holds and later workflow stages remain protected. A changed fingerprint, duplicate issue, invalid label or issue that no longer needs resolution stops the named run.

1. Preview only these entries with `pnpm contribute --migrate-labels --resolutions round-2`.
2. After owner authorization, apply or resume with `pnpm contribute --apply-label-migration --resolutions round-2`. The first run freezes the reviewed list in `resolutions-round-2/resolved.md` alongside its own journal. Reuse the same list on retry.
3. For a later independent set, use a new name. Undo a named set with `pnpm contribute --undo-label-migration --resolutions round-2`. It reads the saved journal and does not need the input Markdown. Routine migration commands without a name use their original journal.

## The main-care job

The main-care job counts the failed runs of the merge queue of the last 24 hours. It has no model (see "A job with no session"). It turns no test off. It runs every 10 minutes and only with its line in `answer.json`: `{ "job": "main-care", "harness": "code", "model": "none", "everyMinutes": 10 }`, or with `--jobs main-care`. The code is in `ze-factory/jobs/main-care`.

The seven rules:

1. **The key of a cause.** A failed test with an id gives `test <project>:<target> <id>`. A test with no id gives the spec path and its title, cut to 80 characters. A failed task with no `FAIL` line gives `gate <project>:<target> <error>`. The error is the first error line in the order of the text, with its file and without its line number. A task that prints no such line gives only its name. A failed job with no failed task gives `step <name>`. The step `Every job succeeded` gives no key.
2. **A cause outside the pull request.** Each key of the run names a file, no named file is in the diff of the pull request, and no check of its head failed or is pending. Else the whole run counts for nothing. A `step` key never counts.
3. **The chain.** A group stands on the group before it. A key that a failed parent group holds does not count. For a gate the task is enough, also with another error. A parent that still runs, or whose log is not read, holds the run back. The job reads the runs of 48 hours for this rule, so that a parent does not leave before its child.
4. **The count.** Three different pull requests in 24 hours. A run that holds the key of a cause with an open issue counts only for that cause. A new cause also needs a run that ended in the last two hours, so that a repaired cause gives no late issue. An older cause takes no run away from a newer one.
5. **After a repair.** Only runs that started after the merge of the repair count. An issue that closed with no merged pull request stops its cause until it leaves the window.
6. **The issue of a cause.** An open P0 issue of a trusted author that names the test or the task in its title, or holds the line `queue-cause: <key>` in its body or in a trusted comment. An issue that a person lowered to another priority stays the issue of its cause: the line, or the title that the job gave it, is enough. The job reads the issues with `priority:P0` and with `scope:test` before the count and again before a filing.
7. **The P0 issue.** Title `fix(<project>): <id or task> fails the merge queue`, labels `priority:P0`, `scope:tools` and `scope:test`, no stage label. The job posts the keys, the runs and the pull requests once. On an issue that stood before, a key that the issue does not hold gets the line `Also failed:`, and it still counts for a cause of its own. `Related:` names up to five open issues that hold the test or its spec file, so that a person can raise one of them.

The right `file-p0` in `jobRights["main-care"]` lets the job file and comment. With no right it names the cause in its summary. It reads at most 20 new runs in one pass and keeps one note for each in its store. A run whose log cannot be read goes behind the runs that it did not try yet. The port calls are `mergeGroupRuns`, `issuesWithLabel`, `comments`, `endedPullOf`, `pull`, `fileIssue` and `postComment`, and `jobsOf` and `jobLog` of the CI runs.

### After the queue removes a pull request

Main-care links an open pull request to the shared cause when the queue removed it for failed or timed-out checks. It uses the newest run between entry and removal. A later successful run, competing workflows for one group or an ambiguous timestamp stops the link. The trusted comment names the removal time, the run and each known cause. It asks for no answer. A later link for the same removal retains the earlier causes.

The job considers a retry only after every linked issue closed and its repair merged into main after the removal. It checks all keys of the failed run again, including keys shared with a group ahead. Missing logs, incomplete jobs, an unknown head or an unreadable fact hold the pull request. The job checks both sides of moves against the person-only paths in `jobOptions.main-care.personMerges`. An empty list disables retries.

The job rereads the head, review, threads, blockers, labels, claims and comments after the diff. An owner hold, conflicting review, live claim, pending check, absent successful `review/verdict` or approval for a different head prevents a retry. The job tries higher priorities first, then lower pull request numbers.

The separate right `queue-again` defaults off. Without it the summary counts ready pull requests. With it the job calls `queuePull` for the reviewed head, reads the queue, and calls `enqueuePull` only if the first call succeeded and left the same removal with no entry. After a lost reply the queue must confirm the same head. The job records `QUEUE RETRY` on the issue. A later pass skips a spent removal even if that marker failed.

### Lint rules newer than a branch

After the repair step, main-care looks at every trusted, non-draft pull request from the repository whose issue is in merge. Owner waits count. A pass fetches once and pins main by commit. The job compares the enabled rules in the root and overrides of the configured list with those at the proven fork point. A severity change alone does not count. A changed rule also counts when another pull request failed it in changed-lint during the last 24 hours, it remains enabled, and its configured source changed.

Only a diff with a `.ts` file qualifies. The job names each rule once on the pull request and posts at most once per head. The comment history is shared by machines. A later rule on an unchanged head waits for the next push. A fresh read checks the head, target and author before posting. Missing Git data, malformed lists or an unproved fork defer the notice. This step never merges a branch or invokes a linter.

The list is a partial view. At the plan baseline `cab42c01a`, 33 of the 133 changed-lint rules were absent from the list and 17 listed rules ran outside changed-lint. The warning describes a possible queue failure. Absence of a warning does not predict success.

## The pr-care job

- The job `pr-care` has no model. It runs every 15 minutes. It is off until `answer.json` has the line `{ "job": "pr-care", "harness": "code", "model": "none", "everyMinutes": 15 }`, or the runner starts with `--jobs pr-care`.
- A move needs a PR of this repository to the base branch of the runner, with an open issue that has one stage label. A process PR, a sync PR, an item with `wait:owner`, `system-change` or `kind:person-built`, and a claimed item never move. The same holds for an issue with two open PRs, and for an item whose newest marker asks a person: a question, `NEEDS-HUMAN`, `MODELS DISAGREE` or `READY FOR OWNER MERGE`. A read that fails moves nothing, and the summary counts it.
- A conflict in code review goes back to green with the marker `MERGE CONFLICT`. This move needs the word `return-code-review` in the config key `jobRights.pr-care`.
- A conflict in plan, plan review or red review, and a failed check in plan or plan review, go back as the row `broken-pr-return` says. A plan that names each conflicting file stays. In plan the job posts only the marker, and none when the newest marker already tells the planner what to do, for example `PLAN GAP` or an answer.
- The same marker comes once for each head of a PR. So an item goes back again only after a push. Put an item back by hand and it stays there.
- A failed check is one that failed, timed out or did not start. The verdict, the job `CI` and a cancelled run do not count: the marker names the job that failed.
- A PR with no open issue gets one comment. A process PR, a sync PR and a fork get none.
- The job writes `Closes #<n>` on the first line of a PR body when the body names one open issue for sure: the closing line stands lower, a line starts with a closing word and the number, or the branch is `issue-<n>` and the body does not name the issue. A line in a code block or in an HTML comment does not count.
- It takes the issue of a PR into `stage:plan` only when nothing is left to read: no stage, no excluded label, no open blocker, no trusted comment, and no word that names a person or holds the work in the title or the body. Else the list says `for-a-person`. The labels `process`, `owner-merge` and `system-change` do not stop it, and the list of words is short. So the sure way to keep an issue is `kind:person-built` or a comment. The job sets the label once for each PR: it notes the PR in its store. When a person takes `stage:plan` off, it stays off. When the note is lost (a lost answer, or another machine), the label can come back while the marker is less than 1 hour old.
- It updates the branch of a PR in green that is more than 50 commits behind, at most once in 24 hours for one PR and at most 2 in one pass. An issue with an open blocker, `wait:owner`, `blocked`, `kind:person-built` or another label that the adoption excludes gets no update. A read that fails counts the PR as not read.
- A process PR, a sync PR, a fork, a PR of a stranger and a PR to another base get none of these three writes.
- A pass moves at most 10 items. It writes the list `pulls.json` and the event `pr-care-list` with the counts.

## The heal job

The stage audit compares the single work stage on an open issue with its trusted issue and PR history. It reads up to 30 records per pass. New records come first, then changed records, then routine refreshes. The audit shares comments with the initial walk. It skips work with a live claim, a claim ref, an owner hold or an ambiguous PR. Missing evidence is reported separately. It never writes a label.

A normal handoff gets an hour. An approved PR can keep the code-review label for 24 hours after approval while checks finish. A later stage answer gets its own hour. Known transitions for added plan files, a spec sync, a plan amendment and a settlement suppress a difference only while that exception is current. A closed decision blocker also excuses a return to plan.

By default the summary gives the number of differences and up to ten issue numbers. The desk reviews a week of summaries after the initial scan has caught up. Set `jobOptions.heal.sendsLabelDiffers` to `true` only after that review. The option puts confirmed differences after ordinary hits. The job remembers each report across temporary holds and failed reads until the stages agree or the difference changes.

Code finds the signs of a sick process in the open issues that have a stage label and a change in the last 7 days. It reads the comments of an issue again only when the issue changed. The job writes nothing on GitHub. A pass of the code runs each hour. A model session starts only for a hit that is new or worse, and 4 hours after the start of the last session at the earliest, also when that session failed. One session gets at most 10 hits, in the input file `hits.json`. A new escalation or a broken gate waits too, so it waits up to 5 hours.

A run is one TRACE comment of a trusted login. A run that ended as `stopped` or `ownership-lost` does not count. The window is 72 hours.

| Sign                                                  | Limit                                                         |
| ----------------------------------------------------- | ------------------------------------------------------------- |
| `too-many-runs`                                       | more than 5 runs in one stage (`jobOptions.heal.runsInStage`) |
| `escalation`                                          | the newest ask is `NEEDS-HUMAN escalation`                    |
| `repeated-failure`                                    | 3 failed or blocked runs in one stage                         |
| `expired-claims`                                      | 3 expired claims in 7 days                                    |
| `two-states`                                          | 4 moves in each direction between two stages                  |
| `two-stage-labels`, `unknown-stage`, `marker-missing` | the state now                                                 |
| `lone-claim-ref`                                      | a claim ref with no CLAIM marker in two passes                |

The stage of a hit is the stage of its runs, also when the issue is in another stage now. When two stages are over a limit, the one with the newest run counts. A hit also holds the newest `cause:` line of the runs in its stage. A note with a `wip:` line keeps its text in `trace.md` on the wip branch. For the hits of a session the job fetches once and reads that file for failed and blocked runs, the newest first, until it finds a cause. When it could not read a newer note, the cause of an older run starts with "of an older run, a newer cause was not read:". When it finds no cause at all and a note could not be read, the cause says "not read".

One gate that stops failed or blocked runs of 3 issues is a hit of its own.

A long claim is a live claim of more than 2 hours with the same commit for 1 hour and no newer comment. A slow run that ends well looks the same, so one or two of them are no hit. Three or more that no session had yet are one hit together, in the list `claims`. A claim with `head=none` never counts. A closed issue with an open PR stands only in the summary of a pass with no session.

A hit that a completed pass had comes again when it has a new sign, a loop or failures in another stage, or a new escalation. It also comes again at the next step: 6, 11, 21 and 41 runs, or 3, 6, 12 and 24 issues of a gate. The summary counts the hits that wait for the next session and the issues that a cut pass did not read. A hit of an issue that was not read has no `comment`: the pass cannot know if the comment stands already, so the model writes none. The store of the job holds the counted runs and what was sent. It holds no text of an issue except the first line of a comment of the job and the `cause:` line of a run, cut to 200 characters. For a failed or blocked run it also holds the lines of the note that start with `wip`.

With `jobOptions.heal.weeklyPart` true, the model also gets the weekly part once in 7 days. The option is off by default.

## The polish job

Code reads the trace notes and counts them for each process page. The model gets only the pages with the most trouble, in `pages.json`. The code part writes nothing on GitHub and nothing in the repository. With no page no model session starts.

The entries are the lines `guess in`, `search in` and `stop in` of a trusted `TRACE` note of the last `windowHours`. A short note keeps its lines in `trace.md` on the wip branch ([effects-and-writes.md](effects-and-writes.md)). The job fetches first and reads that file at the sha of the note (`traceText` of `@better-effect/zf-job-contract`). The job reads the open issues of the board that changed in that time, so an issue that closed in it is not read: its wip branch is gone then too. An issue with no time of change is read last. An issue or a note that cannot be read is counted in the summary. A board, the comments of the polish issue, a commit list or a file that cannot be read fails the pass.

The rule for a page:

- A page that `issuesOfPage` issues name is taken. The page with the most issues is first. A pass takes at most `pagesInPass` pages.
- The job divides `windowHours` into 24-hour periods counting back from the pass. It rounds the oldest period up to a full day. An entry does not count if its page changed on main since the start of its period. With the default 72 hours the job checks changes since 24, 48 and 72 hours ago.
- A line `fix`, `watch`, `ask`, `not-process` or `dropped` of a trusted `POLISH` marker holds its page. So does a pass that completed. A hold ends when the page changes on main, or after `holdDays`.
- At least `waitingFixes` held pages whose newest line is `fix` stop the job from starting another model session. A person merges each process PR. A fix stops counting when a merge changes its page on main, its line is older than `holdDays`, or a newer trusted `POLISH` line for the same page uses a different word. Closing the PR without a merge leaves the fix waiting until one of these happens. The summary gives the number of waiting fixes, the oldest fix and the number of pages waiting behind them.
- `work-order-<n>.md`, the order of a later round, counts as `work-order.md`.
- A file present at the base has `process: true`. For a missing file the job looks back `windowHours` plus 24 hours (96 hours by default). If a commit changed that path in this time, the job counts the page as gone and omits it from the model input. Each other missing page has `process: false`, and its cause is in code.

The store holds the pages of the pass that was asked and the pages that were read. The pages of a pass that did not complete go to the model again.

## The close-finished job

The job has no model. It runs every 30 minutes. It is off. A runner starts it only with the line `{ "job": "close-finished", "harness": "code", "model": "none", "everyMinutes": 30 }` in `answer.json`, or with `--jobs close-finished`. It never runs a command from the text of an issue.

It closes an event issue when its event happened. An event issue names its check by its title or by one line of its body:

| Check           | Title                                                            | Line in the body                                         | Happened when                                                                           |
| --------------- | ---------------------------------------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `ci-finished`   | `event: the workflow CI finishes on the current head of PR #<n>` | `Event-check: ci-finished pr=<n>`                        | each `CI` check of the head ended, and one ended as `success`, `failure` or `timed_out` |
| `ci-job-passed` | `event: the CI job <job> passes on head <sha> of PR #<n>`        | `Event-check: ci-job-passed pr=<n> head=<sha> job=<job>` | the head starts with `<sha>`, and the newest check `<job>` is `success`                 |
| `main-holds`    | none                                                             | `Event-check: main-holds file=<path> line=<text>`        | `<path>` on `main` has a line that equals `<text>`                                      |

Put the check and the sentence authorizing closure before any sample, quote, HTML tag or comment. A fenced block, an unmatched backtick, or an indented code line also ends the part that can authorize closure. An issue with no check stays open. So does an issue with two lines, or with a line that does not parse.

The author of the issue must be trusted, and nothing on the issue may be left to read. So a question keeps it open, also one with an answer. Each other text of a trusted person does too, and so does a sentence in the body that speaks of a close, for example "The person who started the run closes it." Only these sentences leave the close to the job: ``The sweep closes it when the check prints `happened`.`` (also with `command`, `says` and `gives the result`), `This issue closes by itself when the check says "happened".`, and "A person can close it too." Instructions to leave an issue open count anywhere, including comments and samples. With one of these sentences the writer of the issue says that nothing else is asked of anyone. The job does not see a wish in other words beside it, for example "Ask me first.", "Needs approval from valorkin." or "Not before Friday." Leave the exact sentence out when a person must look first. Write one of them into each new event issue that the job may close. An issue with `wait:owner` also needs the right `close-owner-wait` in `jobRights["close-finished"]`.

It also finishes a close that the plan review asked for and that did not land:

| Case       | Newest stage marker     | The marker of the author before it                     | Stage label                 | Close       |
| ---------- | ----------------------- | ------------------------------------------------------ | --------------------------- | ----------- |
| Verified   | an approved plan review | `VERIFIED`                                             | none or `stage:plan-review` | completed   |
| Not needed | an approved plan review | a plan that concludes `Not needed`, with no file block | none or `stage:plan-review` | not planned |

A plan concludes it with a line that starts with `Not needed:`, or with a line or a heading `Conclusion: not needed`. A plan with a line `- What:` has work and stays open. The stage label `stage:plan-review` is still on when the close did not land. An issue in `stage:plan` or another stage stays open, also when a person set the label with no word.

An issue with `wait:owner`, `wait:batch`, `epic`, `blocked`, an open blocker, a claim ref or a question stays open. A blocker or a batch hold keeps an event issue open too. After posting evidence, the job reads the issue, its standing and its comments again before closing. A prior verification or rejection counts as evidence only if it links the current verdict. So does a verdict of less than 30 minutes, one that was edited, and one with a sentence that says to keep an issue open or that a person closes it. The same sentence in the body of the issue holds it too. An issue with a trusted text that is as new as the verdict, or that was edited after it, stays open too.

The job does not read what a text says. Only these exact forms are no text: a line `CLAIM stage=…` or `RELEASED stage=…` that holds only `key=value` pairs, a `TRACE` with only the lines that the runner writes below its first line, `Verified: <link>`, `Not needed: <link>`, `Follow-up filed: #<n>`, and the evidence of the job itself. A settled issue stays open too when it changed more than 60 seconds after its last comment: somebody edited its title or its body, or set a label, and said nothing. The tracker gives no time for an edit of the body alone. So the job does not see an edit that a later comment covers, for example one between the verdict and the `TRACE` of that run. For such an edit a comment, another stage label or `wait:owner` holds the issue. The summary counts the settled issues that stay open for one of these reasons and names up to five of each. A person closes them.

Each close has one comment with its evidence. Right before it the job reads the issue again. Another title, body or label, or a live claim in the comments, leaves the issue for a later pass. An issue that a person opened again stays open, also when another one closed it.

### Parents and epics

At the end of each pass, the job reads open parents with at least one sub-issue and every sub-issue closed. If the list fails, the summary keeps the earlier results and reports the failed read. A failed check on one parent leaves the rest of the pass running.

A parent without the exact label `epic` stays open. If a `stage:` label remains, the job leaves one comment for that count of sub-issues. The job counts parents without a stage separately.

An epic stays open while a blocker, a claim, `blocked`, `wait:batch` or `wait:owner` holds it. Standing epics with an `epic:` label and epics at the tracker limit of 100 children stay open too. A trusted comment other than an exact run line or evidence comment sends the epic to a person. This includes a question even after an answer.

The job checks that the current list has exactly the reported number of distinct children and every one is closed. It waits 48 hours after the latest child closes so a person can link outstanding work. Missing or invalid close times keep the epic waiting. The job lists each child with its close reason in a comment before closing the epic as completed. A reopened epic, a new claim, changed labels or changed text prevent closure.

Write each outstanding task as a sub-issue or on its own checklist line. Each checklist box that names a local child follows the child, even if the line mentions another issue. Otherwise every local issue on the line must be closed. The same applies to every number in a line starting with `Depends on` or `Blocked by`. Instructions about closure still count on dependency lines. A range such as `#2–#5` keeps the epic open until the writer lists each issue separately. A box with no local issue needs a tick. The job reads boxes in quotes, examples and comments. An issue in a different repository cannot satisfy a local reference.

The job sends unfamiliar sections, plain lists, tables and instructions about finishing to a person. The comment quotes the first outstanding line. The job recognizes descriptive sections such as What, Why, Goal, Children, Sub-issues and Tasks. Under Links, Related and Out of scope it checks only instructions about closure. The text checks have limits. A sentence without a recognized instruction word, a plain label like “Exit criteria” without bold formatting, or a request after a child reference such as `- [ ] #2, then the owner signs` may go unnoticed.

The job also looks one level below each closed child. If a child has open sub-issues, the job lists the child and its open count once and leaves the epic for a person. It does not walk deeper descendants. Move unfinished work under the epic or finish it before closing manually. A later pass may close the epic once every condition is met. After writing or reusing its evidence, the job rechecks the roster, reasons, closure times, open descendants, checklist references and current blockers. A failed read leaves the epic open. A different roster under the same evidence count requires a person to reconcile the old comment. The tracker cannot lock the family during a close. If a new child arrives after the read, reopen the epic to keep it open.

## The questions job

The `questions` job rebuilds the issue named by `questionQueue` from open issues with `wait:owner`. It checks the queue every 15 minutes when selected with `--jobs questions` or the following entry in `answer.json`. It is off by default.

```json
{ "job": "questions", "harness": "claude", "model": "claude-sonnet-5-6", "everyMinutes": 15 }
```

### Reading the queue

Replace any previous `code` entry for this job with an available model and harness. The runner skips a `code` entry and logs `job-left-out`. Queue maintenance and decision checks still run without spending model tokens. Keep `route-questions` out of `jobRights.questions` until the process pages in #5270 are ready. Without that right, the summary counts pending work and the job starts no session.

When enabled, the model gets up to ten items in `questions.json` after the queue and decision checks. Each kind needs its own file in `jobOptions.questions.pages`. The first three configured pages handle open questions, quorum and enforcement. The other two kinds need the pages in #5270. The job chooses at most one item per issue per kind, oldest issue first within each row.

| Kind            | Work                                                                                                                                                         |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `open-question` | Route the first unhandled numbered question. Leave previously answered or reopened questions, human actions and questions with a `Never:` rule to the owner. |
| `no-question`   | Explain an otherwise unexplained wait or ask a question. The job never routes its own questions.                                                             |
| `quorum`        | Check a decision after 24 hours. A new quorum marker allows another look after one hour.                                                                     |
| `enforcement`   | Find or file the enforcing issue for a recorded answer. Leave the final comment `Enforced by #<m>`. Only the code can close the decision.                    |
| `cause`         | Group questions by the answer or repair they need. The only write is a trusted single-line comment of the form `Cause: <key> (Q<n>)`.                        |

A cause key has one to six lowercase words or numbers separated by hyphens, at most 60 characters. Only the newest valid comment after the question counts. Each part of the queue groups matching keys while keeping each issue and tick separate. A gate in the title takes precedence. A matching `gate-<name>` key joins that group. A cause line alone never changes a label.

The local store records the work sent to each run, completed inputs, attempts, stuck items and cached quorum markers. A new question edit, title, body, marker or answer can renew the relevant work. Label changes and unrelated comments do not. New work precedes retries. Failed items return one at a time, fewest attempts first. After three failures they wait for a change and appear under “A model could not finish this” except for cause keys. No session starts after an incomplete scan or without eligible work. Models must never remove `wait:owner` or speak for the owner.

Above the owner questions the job reports four kinds of delay. These notices only change the queue body. A failed read leaves a warning. A lost lease stops the write. Times are UTC and do not advance with each pass.

- **A runner is silent** names the latest start on each machine that has no ordinary end and whose last beat or start is older than 30 minutes and younger than seven days. A crash line leaves the start visible. The job reads all open sweep logs and those closed in the last seven days. When one cannot be read, it withholds the machine names.
- **A runner takes little work** names a machine with a beat in the past 30 minutes and a start at least three hours ago. It must have taken fewer than ten trusted claims in those three hours and have an idle worker that the picker finds eligible for an issue waiting over four hours. The line gives the count, the last claim time (or start time for zero claims), and an example issue. The job reads repository comments once across those machines and counts by creation time, so lease renewals do not count again. Restricted workers publish their allowed stages on the existing beat. A crash or runner hold removes the machine from this notice. Slot and vendor holds, busy workers and downstream limits rule out work that cannot start. A failed claim read gives a warning instead of a zero.
- **Workers take it and drop it** lists five or more consecutive claims that ended with `stopped` or `blocked`, regardless of run length. A normal release, handoff, verdict, stage change or end of a hold restarts the count.
- **Waits for more than 4 hours** lists delivery stages after plan and model decisions. The wait starts at the latest stage label, release, claim expiry, end of an owner wait, blocker close or model agreement. A manual removal of a dependency without closing it has no close time to record. The pick and queue use the same blocker rule. Batch members and parked P3 work are omitted. A P3 that blocks another issue remains eligible. Work behind an open blocker appears only after 24 hours in code review or merge and names the blockers. An agreed model decision no longer holds the item.

Both work lists show the ten highest priorities, oldest first within a priority, plus any remaining P0 issues and the number omitted. The job caches issue and pull updates with blocker counts and decision labels. A change or unreadable entry causes a new read. No notice grants a right to act on a delay.

The queue separates questions, actions for a person, merges, escalations, outside events, answered questions whose label stays, and issues without questions. Each part uses pick order. Questions about the same local gate appear together. A line shows each additional open question below the first. A decision issue without a question comment uses its title. A refused write asks a person to act. A wait for another issue names its question and shows whether it has an answer.

Answer in a comment on the issue, for example `ANSWER Q46 on #7 (owner, 24 Dec): A`. The same number can occur on different issues. Ticks and notes in the queue have no effect on a decision. A tick stays while its line has the same text. The job compares each line with the eight-character SHA-256 marks it saved in the body. It moves changed or added text to **Your notes**, quoting the line above for context. If the marks are missing, it keeps the whole old body under **Text from before**. The job reads the body just before editing it. A concurrent edit between those two requests can still be lost.

The version 1 store keeps the facts for each waiting issue by `updatedAt`. A read failure keeps its previous line and tick with a warning and retries next pass. An incomplete pass saves progress without publishing a partial queue. Each pass refreshes linked questions and pulls, even for an unchanged issue. A merge requires a trusted pull from this repository on `issue-<n>`, open and out of draft, at the exact head named by the marker with a clean merge state. The line names up to three failed checks.

### When the job can take a label off

Both label rights in `jobRights.questions` start off. Keep `take-wait-off` disabled until the policy in #5270 permits it and #5632 is on main. Without it, a qualifying issue appears as ready to be freed. The additional right `take-settled-wait-off` allows a settlement to count. Otherwise the owner answers must independently pass every rule.

1. System changes, epics, decisions, tracking issues, the queue, person-built issues and issues with a **What a person** heading keep their labels.
2. The latest label addition must be known. Every trusted ask since the previous removal must be a question. At least one must fall within ten minutes of the addition. A merge marker, `Never:` in question prose, an unnumbered question or an unanswered question anywhere on the issue keeps the label.
3. Each numbered heading asks its own question. One reply ends one question. An owner `ANSWER` uses the first number in its head before any source citation, or the number directly after the head. A `SETTLED by` comment must name it after the first colon, say it needs no decision, or identify an option of that question. A reference to another issue counts only there. An explicit reopening needs a later reply. For display only, a later answer, settlement or removal notice that ends no other question can clear an unnumbered question.
4. Every current reply must be newer than the label and say `` `wait:owner` is removed. `` as a separate sentence following a full stop outside code. Another sentence keeping the label prevents the write. Edits count at their edit time. Edited replies and later trusted words prevent removal, apart from routine run records and the job's own exact comment. The newest reply must be at least two hours old.
5. The job reads the live issue, comments and label history again. It posts the evidence once, rechecks before removal and drops a freed issue from this pass's queue. If removal fails after posting, the next pass can reuse the comment.

### When the job can close a decision

After publishing the queue, the job checks open `kind:decision` issues without a stage or `wait:owner`. Keep `close-decision` out of `jobRights.questions` until the morning report (#5755) is on main and the policy in #5270 permits it. With this right off the job reports eligible decisions as ready and leaves them untouched.

A decision needs an owner answer and a sentence such as `Recorded as DL-519.` for every question. The last trusted comment mentioning a number must be its answer. A waiting word or question mark in the answer keeps the number open. A title such as `Owner decision Q440 (DL-519): the rule` or `Owner decision Q440 / DL-519: the rule` can serve as its own record when there is no reply or new ask. An unresolved action, a person-only action, an unnumbered question in a comment, a reopened issue or an open dependent holds the decision.

A trusted author must confirm the enforcing issue with a separate comment such as `Enforced by #900` after the answer. The link must name a different readable issue in this repository. An open or closed issue qualifies. Any subsequent trusted word or edit after the answer holds the decision, except a run marker, a one-line spec sync, an enforcement line or the job's receipt. With a title alone, this rule covers the whole conversation.

The job caches missing evidence by issue update time and checks dependents on each pass. Before closing it reads the issue, standing and comments again on both sides of posting the answer and enforcement links. A retry reuses that comment. GitHub does not offer a single atomic read and close, so a change can still land after the last read.

The version 1 store records the number in `closing` before the close request. A successful response or a confirmed closed state after a lost response moves it to `closed`. A confirmed open state means the attempt failed and can be retried. If the read fails too, the number stays in `closing` for the morning report to distinguish uncertain outcomes from confirmed closes. Neither list is truncated.

### Morning report

After updating the queue and checking decisions, the first complete pass at or after 05:00 UTC looks for a trusted `MORNING REPORT YYYY-MM-DD` on the question queue. A report from the watch or another login counts. The job checks the queue again before posting and confirms publication before advancing its local day. A lost response leaves the next pass to read the queue. Deleting a published report does not clear a runner's local day or restore receipts that it already reported. A runner without that local day may publish again after deletion.

Silent runners and the three longest gaps over an hour come first. The job reads the start and end lines from all sweep logs of the past week. A crash line can come from the next start, so the last beat marks the end in that case. No gap follows the final run. Lease activity comes from the newest trusted lease comment for each job, with the same expiry limit as the runner. The report names jobs whose leases ended within 48 hours, even if the original comment was older. The Board covers the questions job itself.

At 1,800 comments on the newest open sweep log or the queue, a person or the desk files its successor. For a new queue, change `questionQueue` too. Five owner actions follow. P0 comes first even with no dependent issue, then the acts with the most dependents. Counts include uncertain merges and other waits. A failed read appears as unknown. The answer list shows a newer owner or owner desk answer to a Never question while the label still stands. The job keeps the ten newest settlements of a wait and up to 50 from freed issues. Each report lists up to ten settlements from the past week and skips links already reported.

The decision section distinguishes locally confirmed closes, uncertain closes, failed attempts and held decisions. It checks closed decisions for the signed receipt from another runner. The lookback covers at least seven days and reaches back to the last successful decision scan after an outage. A hidden timestamp records the start of that scan. The next report retries each unread decision, even if its label changed. A receipt alone cannot establish who closed the issue. Numbers leave local memory only after appearing in a trusted report. Closing still requires the separate right and policy described above.

The pull request section also covers process changes. The final hidden main revision gives the next report its starting point. When a fetch or history read fails, the previous revision stays. With no valid starting point the job records a new baseline and leaves the count unknown.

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
- The read back confirms the take only when it shows the posted comment as a live lease of this holder and this job (`confirmLease` in `ze-factory/domain/jobs/src/job-post.ts`). A read that does not show it, for example a stale read just after the post, counts as a failed read back. The runner undoes the lease and stands by with the why `failed`. The next check, 5 minutes later, takes the lease again.
- When the sweep log rotates, a beat moves the lease. It posts a new lease comment on the new log and reads it back. Only a read back that confirms the new comment ends the old comment and moves the run record (`moveLease` in `ze-factory/domain/jobs/src/job-beat.ts`). When the read back fails or does not show the new comment, the runner deletes the new comment and keeps the old lease and its record. The lease is then unknown, and the next beat tries the move again. A newer live lease of another holder on the new log ends the lease as lost.
- A pass has a limit of three times the interval of the job, at least 30 minutes. The runner cuts a pass at that time. The job order names the end of the pass.
- A pass that fails 3 times in a row (the line `failed-passes` of the limits file; with no line, a cause of a failed pass that comes back) parks the slot with the cause `job-passes` and releases the lease. The slot shows `parked: job-passes`. After 60 minutes the runner lets one pass go. A good pass lifts the park. A failed pass parks the slot again with a longer wait, at most 4 hours.
- The release acts only when the newest lease is the own comment of the slot. It ends that lease and gives the ref back. When the newest lease is another comment, the release drops the run and writes nothing.

## Tracker writes of a pass

- The runner cuts a pass at its limit. A write of the job can be cut in the middle: the first write stands and the second is not done.
- The job order says that each tracker write of the task is safe to repeat: the job reads first and skips a write that stands. The next pass of the job runs the same steps in the same order, and so it finishes a cut write.
- The runner bounds a write only by this limit. It keeps no list of the writes of a pass and repairs none.
- The job order holds rule 8, `Your pass ends at <ISO time>. The runner cuts it then.`, and rule 9, the rule of the repeat. The rules of the session host follow from rule 10.

## Scenarios

The scenarios of steps 1 to 9 are in `ze-factory/docs/runner/pick-and-claim-scenarios.md`.

| Step | Scenario                                     | Kind        | Handled by                       | End state                                                                                          | Test id                        |
| ---- | -------------------------------------------- | ----------- | -------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------ |
| 10   | Take the lease                               | valid       | the section "The job lease"      | the slot holds the lease and beats it                                                              | doc                            |
| 10   | The confirm read fails                       | exceptional | `publish`                        | the lease is undone and the slot stands by with the why `failed`                                   | JLS-44                         |
| 10   | The confirm read misses the own lease        | exceptional | `confirmLease`                   | the lease is undone and the slot stands by with the why `failed`                                   | JLC-01, JLC-02, JLC-03         |
| 10   | The move to a new sweep log is not confirmed | exceptional | `moveLease`                      | the old lease stays, the new comment is deleted, the lease is unknown until the next beat moves it | JLC-04, JLC-05, JLC-06, JLC-07 |
| 10   | Two machines use one agent id                | invalid     | `takeDecision` with `ownLeaseID` | the second machine stands by and warns once                                                        | JLS-42, JLS-43                 |
| 10   | A lease of an untrusted login                | invalid     | `leasesOf`                       | ignored                                                                                            | JLS-40                         |
| 10   | A lease that nobody beats                    | exceptional | `isLive` cap                     | the lease ends 2 leases after its last edit                                                        | JLS-41                         |
| 10   | A job write is cut at the pass limit         | invalid     | rules 8 and 9 of the job order   | the next pass repeats the steps and finishes the write                                             | JOR-30, JOR-31                 |
| 10   | A person starts a job by hand                | invalid     | the task step 1 (WP6, m14)       | the task stops                                                                                     | WP6                            |
