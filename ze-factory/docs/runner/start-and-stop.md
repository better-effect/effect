# The life of the runner: start, tick, stop

This file says how the runner starts, what one tick does, who owns each phase of a run, and how the runner stops. Packages: `ze-factory/apps/cli` (flags, start checks, modes), `ze-factory/domain/director` (the loop), `ze-factory/adapters/host-node` (exec, files, signals). The home folder and the files in it are in `ze-factory/docs/runner/state.md`.

## Platform

- The runner runs on macOS and on Linux. It needs herdr-core, a POSIX shell and `ps`. No Windows branch exists.
- Both time bounds of the runner use the wall clock: `--max-minutes` and the failure window of the breaker. A jump of the clock moves them by the size of the jump. The clock of Node that does not count a sleep of the machine is not used, because a person reads `--max-minutes` as a time on the clock.

## Flags and modes

- A run flag changes how the runner works. A mode flag makes the command do one other thing and exit: `--stop`, `--status`, `--report`, `--check-core`. Two modes at once are refused.
- A mode refuses each run flag. The run flags are `--setup`, `--dry-run`, `--once`, `--any-reviewer`, `--allow-unpriced`, `--first`, `--only`, `--states`, `--jobs`, `--space`, `--base-ref` (when not the default) and the four `--max-*` flags. The message is `<mode> takes no run flag: <flag>`. `--config` and `--hc` stay allowed. `--since` stays allowed with `--report`.
- `--first <n>` with an item that `--only` does not list is refused with `--first <n> is not in --only`. A refusal is a usage error, exit 2.
- `--once` ends the runner after one run for each slot of this start. A slot that a second start keeps from the first one counts the kept run as its one run.
- `--max-items n` ends the runner after n runs. `--max-items-per-slot n` ends it when each worker slot did n runs. `--max-minutes n` ends it after n minutes of this start. Each one is a drain: the runs that work end by themselves.
- `--max-prs n` opens no new pull request after n. With 0 the runner opens none. It does not stop: the runs that need no pull request go on, and a run that would open one ends without it.
- `--dry-run` takes the lock like a start, so it refuses to run while a runner runs (exit 5). It runs the checks of the machine, the pick and the checks before a claim. It prints the work orders that it would make. It writes nothing to the tracker, starts no session and does not move the clone.
- One runner runs for each home folder. A second runner on another home folder (`AGENT_DIRECTOR_HOME`) has its own lock and its own state. The two share the lanes of the heavy queue, so they never run more heavy jobs than the width allows.

## The start checks and go

1. The flags are parsed. A wrong flag is exit 2.
2. The config file and the harnesses are read, and the machine is checked: the gh login, the config of the main clone, the gate commands (`4c`), the harness versions and logins, the prices, the telemetry, herdr-core. A failed check prints a line `FAIL` with its fix and ends with exit 1.
3. The main clone is found from the folder where the command runs. A linked worktree of the clone works: the runner uses the main clone that git names.
4. The lock of the home folder is taken. A live holder gives exit 5 and the line that names the home folder, the pid and the lock file to remove when no runner runs. The stop file of an earlier runner is removed when the lock is taken.
5. The state file is read. An invalid file ends the start with exit 4 and a fix line. A state file of another main clone is refused only when it holds a run or a used session. An idle one is replaced, and the runner writes the event `state-replaced` with the repository and the clone that it replaced.
6. The summary is printed and the runner asks for "go". Input that ends before the answer is no "go": exit 3, and nothing moved.
7. After "go" the clone stands on the base ref (not in a dry run, and not when the clone has changed files). The loop starts.

The runner frees the lock at each end of the command. A process that dies leaves a stale lock. The next start takes it over (see `ze-factory/docs/runner/state.md`).

## The tick

The loop runs one tick every 15 seconds (`TICK_MS`). A tick does these steps in this order:

1. Refresh the herdr-core view of the terminals.
2. Read the control input: the signals, the stop file, the caps and the breakers, and the stop order of the team. A stop that is due ends the tick. A hold that is due is probed in a task of its own.
3. Launch one task for each slot that has work (`prepareClaimed`, `sendFirst`, `watchRun`, `resume`). A slot task runs beside the tick and owns its slot until it ends.
4. Launch the claim task when a slot is free. The claim task claims the items, and its walk stops when a stop is due (`keepGoing`). A claim in flight completes. One claim task runs at a time and it has at most 5 minutes (`CLAIM_TICK_LIMIT_MS`).
5. Launch the job slots, the telemetry check and the start beat of the sweep log.
6. Check the health of herdr-core. A core that is down starts the hold `core-down`.
7. Refresh the summaries of the slots.

A slot task never waits for the claim task, and the claim task never waits for a slot task. A claimed slot gets no slot task while the claim task runs.

## Each phase: its owner and its deadline

| Phase                                        | Owner that drives it                                             | Deadline                                                                               | End at the deadline                                                     |
| -------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| pending (phase `free`, a run, no comment id) | the claim task (`resolvePending`), the drain (`endClaimed`)      | `limits:lease` from `phaseAt` while the markers stay unread                            | dropped, no write                                                       |
| `claimed`                                    | the slot task (`prepareClaimed`); a drain ends it (`endClaimed`) | the prepare steps; the beat budget for ownership                                       | failed with the prepare cause, or `ownership-unknown: <class>`          |
| `ordered`                                    | the slot task (`sendFirst`); a drain ends it                     | 5 minutes for the session (`NOT_READY_MS`); the beat budget for ownership              | `session-not-ready`, or `ownership-unknown: <class>`                    |
| `launched`                                   | the slot task (`sendFirst`, then `resumed`), also under a drain  | the proof limits of the launch                                                         | `running`, or `prompt-not-delivered`                                    |
| `running`                                    | the slot task (`watchRun`)                                       | the watch limits (`silence`, `hung-model`, `hung-tool`, `silent-run`); the beat budget | the stuck causes, or `ownership-unknown: <class>`                       |
| `finishing`                                  | the slot task (`resume`); faults are contained                   | the release budget; a second fault abandons the run                                    | released, or abandoned with the claim named                             |
| any, at a stop now                           | `stopNow`                                                        | 120 seconds for each slot (`RELEASE_BUDGET_MS`)                                        | the claim named live                                                    |
| any, at a third signal                       | `finishAll` in a hurry                                           | 20 seconds (`HURRY_END_MS`)                                                            | exit 130, claims named                                                  |
| any, at a fourth signal                      | the signal listener                                              | at once                                                                                | the live commands are killed, then the process; the next start recovers |

The beat budget: the beat is the proof that the runner still owns the claim. When the beat cannot read the markers for the length of the lease, the run ends with the cause `ownership-unknown: <class>`. The cause is on the director side: it counts for no breaker of a slot. A run that ends this way keeps its worktree, and the model gets no key.

## Caps, breakers and holds

- A cap ends the runner by a drain: `--max-items`, `--max-items-per-slot`, `--max-minutes`.
- A breaker never ends the runner. It starts a hold: a record in the state (`holds`) with a scope, a cause, the evidence, the time of the next probe and the number of the attempt. The runner waits, probes and lifts the hold by itself. Only a person ends the runner: a signal, `--stop`, the stop file, a cap or `--once`.
- The record is `HoldRecord` in `ze-factory/contracts/model/src/hold-record.ts`. It has the fields `scope`, `cause`, `since`, `attempt`, `nextProbeAt`, `probing`, `evidence` and `escalatedAt`. The evidence has at most 300 characters and holds no secret. The record lives in the state file and survives a restart (`docs/runner/state.md`, the section "Holds").
- A hold has one of three scopes. A runner hold (`runner`) stops every new claim and every job pass. A vendor hold (`vendor:<vendor>`) stops the slots of that vendor. A slot park (`slot:<slot>`) stops one slot. Runs that work go on to their end in each scope.
- The causes of a runner hold: `tracker-down`, `credentials`, `permission`, `git-remote-down`, `gate-tools`, `runner-fault`, `core-down`, `disk-low`, `state-unwritable`, `team-stop`, `self-update`, `base-move`, `failed-runs` and `environment`. The causes of a vendor hold: `provider-limited` and `harness-screen`. The causes of a slot park: `model-failures`, `run-defect`, `session-pushed`, `esc-withheld`, `start-screen`, `blocked-dialog`, `harness-no-exit` and `job-passes`.
- Each run end has a class. Only a failure of the model (class `model`) counts for the slot, for the item skip and for the window of the runner. An end that the runner or its machine caused (class `environment`: an outage, a lost session, a gate tool fault) counts only for the environment window and gives its item a short cooldown. A stop by a person counts nowhere.
- 6 model failures in 30 minutes, over all slots, start the runner hold `failed-runs`.
- 6 environment ends in 30 minutes (`breakers.environmentFailures`) start the runner hold of their most frequent cause: `tracker-down`, `git-remote-down`, `gate-tools` or `environment`.
- 2 runs in a row of two different items that end with a cause that starts with `gate-tool-fault` (`breakers.gateFaultsInRow`) start the runner hold `gate-tools`. A good end sets the count back to 0.
- The hold counters start again from 0 after a hold starts, so a lifted hold does not start again at once.
- A fatal answer of the tracker (lost credentials, a 403 on the sweep log) is read once and confirmed by its probe before it holds: a probe that passes means no hold. A gate command that cannot start refuses that claim at first, and a second finding in the next tick holds the runner with `gate-tools` or `runner-fault`.
- A core that does not answer for `breakers.coreDownSeconds` (120 seconds, measured by the monotonic clock) starts the runner hold `core-down`. The runner never starts, kills or removes the core or a terminal. The probe asks the core. A core that answers again with a new id gets its slots prepared again, and the hold lifts.
- A line `STOP CONTRIBUTE` of the team starts the runner hold `team-stop`, not a drain. The probe reads the sweep log every 5 minutes (a full read each hour) and lifts the hold when the line is gone. The runs that work go on.
- A usage limit, provider errors, a stopped provider or a harness status `error` hold the vendor with `provider-limited`. The hold lifts when no run of that vendor waits any more. Two slots of one harness that park on a start screen within 10 minutes hold the harness with `harness-screen`.
- A slot with 3 model failures in a row (`limits:failed-runs`) is parked: a slot hold `model-failures`. The slot shows `parked: model-failures`. A defect twice in one run (`run-defect`), a push by the session (`session-pushed`) and an `esc` that the runner withheld (`esc-withheld`) park the slot the same way. A start screen, a blocked dialog and a harness that does not exit park the slot too (`docs/runner/sessions.md`). Three failed passes park a job slot (`docs/runner/jobs.md`).
- The wait before a probe starts at a base and doubles with each failed probe, up to a maximum, with a jitter of about 25 percent. A runner hold waits 60 seconds at first and at most 30 minutes (`breakers.holdBaseSeconds`, `breakers.holdMaxMinutes`). A vendor hold waits 15 minutes at first and at most 120 minutes. A slot park waits 15 minutes at first and at most 4 hours, and a job slot park waits 60 minutes at first. The hold `team-stop` waits 5 minutes. A restart makes the runner holds due at once, and drops the holds `self-update` and `base-move`.
- A probe asks one cause and sends no key to a harness. The probes are in `ze-factory/domain/director/src/hold-probes.ts` and `holds.ts`: `tracker-down` reads the login; `credentials` reads the login and compares it with the saved one; `permission` reads the sweep log issue; `git-remote-down` reads the remote head; `gate-tools` and `runner-fault` run the gate start check; `disk-low` reads the free space; `self-update` and `base-move` wait one hour. A probe that is late or that throws is a failed probe. A cause with no probe waits 15 minutes.
- The half-open probe: the causes `failed-runs`, `environment`, `provider-limited`, `model-failures`, `run-defect`, `session-pushed` and `job-passes` are probed by real work. At its due time the record becomes `probing` and lets one claim through (one slot of the vendor, one slot of the park, or one slot of the runner when no run works). A good end lifts the hold. A failed end of the same class gives the next attempt with a longer wait. A record with no end for 30 minutes (`breakers.probeQuietMinutes`) lifts.
- The report: a hold start prints `contribute: held (<scope> <cause>): <evidence>. Next try at <hh:mm>.` and logs the event `hold-start`. A lift prints the minutes that it lasted. Each terminal of a held runner or vendor shows `held: <cause>`, and a parked slot shows `parked: <cause>`. The START line of the sweep log carries `held=<scope>:<cause>@<since>>next<time>` for at most 5 holds, and the notes `dirty-main=<files>`, `newer-self=yes` and `heal-failed=<files>`.
- The escalation: a hold that lasts `breakers.holdEscalateHours` (4 hours) posts one comment on the sweep log whose first line is `NEEDS-HUMAN hold <scope> <cause>`. The record keeps `escalatedAt`. The comment is posted again only after 24 hours. A failed post is tried again at the next due probe. The runner keeps probing and resumes by itself.
- A first signal during a drain that a cap or a breaker started prints one line that says the runner already drains. A second signal is a stop now.

## Stop paths

- First signal (`ctrl+c`, SIGINT): a drain. No new claim. Each run that works ends by itself. The line names the cause of the stop and says how many runs still work.
- Second signal: a stop now. Each run gets its exit keys, a release with the reason `stopped`, and the line names each claim that can still be live. The runner waits at most 120 seconds for each slot.
- Third signal during the stop now: the hurry end. The runner gives each step 5 seconds and the whole end 20 seconds. It exits 130 and names each claim that can still be live.
- Fourth signal: the runner prints a line to the error stream and ends every command that it runs. It sends SIGKILL to the process group of each live command and to each descendant of it, for at most 2 seconds. Then it kills its own process with SIGKILL. The shell shows exit status 137. The next start recovers the claims. This is the one place where the runner does not exit with a code of its own: the lint rule `node/no-process-exit` forbids `process.exit`.
- SIGTERM and SIGHUP count as a signal like SIGINT. After SIGHUP, the terminal may be gone: the runner writes what it would print to the event log (event `console`) and does not crash on a write error.
- `pnpm contribute --stop` writes the stop file with a drain order. `--stop now` writes a stop now. The runner reads the file at each tick and removes it at once. A start removes an old stop file when it takes the lock. A start that finds a live runner leaves the file alone.
- The stop order of the team: a line `STOP CONTRIBUTE` or `STOP CONTRIBUTE <prefix>` in the body of the sweep log issue or in a comment of a trusted person. The runner reads it at the start beat, from the open sweep log, so a rotation of the log does not hide it. A line inside a comment of a job marker or inside a fenced block is no order. The runner reads it every 5 minutes and holds the claims with `team-stop` (the section "Caps, breakers and holds"). It lifts when the line is gone. The runs that work go on to their end.
- A stop now ends each command that runs, with its whole tree: SIGTERM, then SIGKILL after 5 seconds. A drain does not kill a running gate. The gate ends by itself and its lane frees when the command returns.
- A stop with live claims exits 0 and names each claim. A fault after the stop exits 4.

## Faults of a slot

- A slot task is contained. A failure or a throw of one task never stops the other slots. The run of that slot ends with the cause `defect: <text>`.
- The runner writes the state once more after each fault. When it cannot write the state, it keeps the new state in memory and starts the runner hold `state-unwritable`. The hold stops the claims. Each probe writes the state again, and the hold lifts when the write works. No fault of the state file ends the runner.
- A step of a tick that fails is named in the event `tick-step-failed`. The loop goes on with the next tick. After three failures in a row it waits four ticks. A stop (`--stop`, a signal, a cap) still ends the runner.
- A second fault of the same run abandons the run: the slot is freed, the claim is named in the log and no write goes to the tracker. No start recovers it, because the slot keeps no record of the run. The claim lapses at its lease end (`leaseUntil`), and a person sees the slot as free with that claim named in the log.
- A refused continue of a paused run (`continue-refused: <why>`) ends that run alone. The runner goes on.
- The end of the runner waits at most 30 seconds (`SETTLE_LIMIT_MS`) for the slot tasks, then names the tasks that are left (event `tasks-left`).

## Commands and process groups

- Each command that the runner runs through `exec` starts as the leader of its own process group (`detached: true`). The runner signals only a group that it made itself.
- At the time limit or at an abort the runner first reads the process list and keeps the descendants of the command, found by the parent pid. Then it sends SIGTERM to the process group of the command, and SIGTERM to each descendant of the list that is still the same process (the same pid and the same start time). Five seconds later (`KILL_GRACE_MS`) it sends SIGKILL to what lives. A process that left the group, as the task processes of Nx do, is ended this way. A group or a process that is gone (ESRCH) or that the runner may not signal (EPERM) counts as gone.
- The runner signals only the group of a command that it started and the descendants of that command from its own list. It never signals pid 0 or 1, its own process or its own group.
- The exec returns at most `timeout + 5 s + 0.5 s + 100 ms` after its limit. After the leader exits, the runner reads the output for 0.5 seconds more (`PIPE_GRACE_MS`), so a grandchild that holds the pipe cannot hold the exec.
- No signal is sent after a normal end. A time limit or an abort that falls into the 0.5 seconds after a normal exit ends nobody, and the exec gives the real exit.
- A command that must outlive its exec starts its own session. A process of such a command is a descendant, so the time limit ends it too (Nx tasks are an example).
- The hang check: an exec with `hang` reads `ps` twice, 5 minutes apart. The check reads the whole tree of the command: each member of its process group and each descendant by parent pid, in whatever group it runs. A tree in which no process is new and no process used time between the two reads is hung. A command that works in child processes of their own groups, as `pnpm nx` does, is not hung. The check only reads.
- A command that reads the terminal (for example an ssh passphrase) fails at once. It has no terminal.

## The sweep log lines

- START: the runner posts it in the sweep log issue after the first state write. The comment ids of the line go to the state file. A new start clears the ids of the earlier start before it posts, so a crash before the START line closes no wrong start.
- Beat: the start beat edits the START line about every 5 minutes. It stops before the END is posted.
- Follow: at each start beat the runner reads the open sweep log (`tracker.sweepLog()`). When the log rotated, the runner moves START, beat and END to the open log and writes the event `sweep-log-followed`. When it cannot, it writes `sweep-log-follow-failed` and goes on.
- END: the runner posts it after the last run ends. A stop with live claims names each claim in it.
- Crash END: at the next start, a state with a START comment and no END comment gets an END line that says the earlier start crashed.
- GitHub failing at the START line: the start ends with exit 4 before any recovery runs.

## Exit codes

| Code | Meaning                                                                                                                       |
| ---- | ----------------------------------------------------------------------------------------------------------------------------- |
| 0    | A stop with no live claim, or with live claims that the line names. A dry run, a status, a report or a core check that ended. |
| 1    | A check of the machine failed and nothing started.                                                                            |
| 2    | Usage: a wrong flag, two modes, a mode with a run flag.                                                                       |
| 3    | No "go": the answer was no, or the input ended.                                                                               |
| 4    | A fault after "go", an invalid state file before go, a breaker, or GitHub failing at the START line.                          |
| 5    | Another runner runs with this home folder.                                                                                    |
| 130  | A third signal during the stop now.                                                                                           |
| 137  | The shell status of a fourth signal (SIGKILL).                                                                                |

## Scenarios

The first column is the step of a run. A test id names the case that holds the row.

| Step      | Scenario                                                        | Kind        | Handled by                             | End state                                                                | Test id                       |
| --------- | --------------------------------------------------------------- | ----------- | -------------------------------------- | ------------------------------------------------------------------------ | ----------------------------- |
| flags     | `--max-prs 0`                                                   | valid       | `cli-usage.ts`                         | the runner opens no pull request and keeps working                       | AD-CLI-03, AD-CLI-51          |
| flags     | a mode flag with run flags                                      | invalid     | `flags.ts`                             | exit 2 with the flag named                                               | AD-CLI-44                     |
| flags     | `--first 5 --only 7`                                            | invalid     | `flags.ts`                             | exit 2                                                                   | AD-CLI-45                     |
| start     | cwd is a linked worktree                                        | valid       | `mainCloneOf`                          | the runner works on the main clone                                       | AD-CLI-48                     |
| start     | stdin is no terminal (piped go)                                 | valid       | `terminal.ts`                          | starts                                                                   | ADTM-04                       |
| start     | stdin closes before go                                          | exceptional | `summary.ts`                           | exit 3, nothing moved                                                    | AD-CLI-49                     |
| start     | ctrl+c before go                                                | exceptional | Node default (no listener yet)         | exit 130; the next start takes the stale lock                            | ADF-17                        |
| start     | two starts take one stale lock at once                          | exceptional | `stale-take.ts`                        | one runner; the other gets exit 5                                        | ADF-16                        |
| start     | a stale lock whose pid now runs another process                 | exceptional | the fix line                           | exit 5 with "remove <home>/director.lock when no runner runs"            | AD-CLI-43                     |
| start     | a second runner on another home                                 | valid       | separate locks, shared lanes           | both run                                                                 | doc                           |
| start     | the state file is invalid before go                             | invalid     | `director-files.ts`                    | exit 4 with the fix line                                                 | ADF-18                        |
| start     | `--dry-run` while a runner runs                                 | valid       | `cli.ts` lock                          | exit 5                                                                   | AD-CLI-50                     |
| state     | unknown fields or not JSON                                      | invalid     | `director-files.ts`                    | exit 4 with the fix line                                                 | ADF-18                        |
| state     | a crash in the middle of a write                                | exceptional | temp file and rename; tidy at the lock | a whole file; dead temp files removed at the next lock                   | ADF-19                        |
| state     | power loss after the rename                                     | exceptional | not done (no fsync)                    | an empty file gives exit 4 with the fix line                             | ADF-18                        |
| state     | a state of another clone or repository                          | invalid     | `start-state.ts`                       | the start is refused with the clone named, when it holds a run           | AD-CLI-40, AD-CLI-41, ADLP-46 |
| state     | `events.jsonl` grows                                            | exceptional | rotation at the lock                   | at most about 100 MB; the report reads both files                        | ADF-20, AD-CLI-46             |
| state     | `runsDone` kept across starts                                   | invalid     | `loop-start.ts`                        | counts this start; a kept run counts 1                                   | ADLP-14J                      |
| tick      | the normal tick order                                           | valid       | `loop.ts`                              | written in this file                                                     | ADLP-01..07                   |
| tick      | a tick overruns on a slow claim                                 | exceptional | claim task                             | signals and other slots go on                                            | ADLP-35                       |
| tick      | an exec whose grandchild holds the pipe                         | exceptional | `exec-run.ts`                          | the exec ends at most 5.6 s after its limit or abort                     | ADX-11, ADX-14                |
| tick      | the clock jumps                                                 | exceptional | wall clock by design                   | the caps move by the jump                                                | none                          |
| tick      | a slot task fails or throws                                     | exceptional | `loop-contain.ts`                      | the run ends `defect:`; a second fault abandons it; the runner goes on   | ADLP-32, ADLP-34              |
| tick      | a slot task fails while the state file cannot be written        | exceptional | the probe of `loop-contain.ts`         | exit 4                                                                   | ADLP-33                       |
| caps      | `--once` or `--max-items-per-slot` on a second start            | valid       | `loop-start.ts`                        | one run per slot of this start                                           | ADLP-40, ADST-46              |
| caps      | `--max-prs n` reached                                           | valid       | the claim order and the effect check   | no new pull request; the runner goes on                                  | doc                           |
| caps      | a first ctrl+c during a cap, breaker or team drain              | valid       | `loop-control.ts`                      | one line "the runner already drains"                                     | ADLP-42                       |
| caps      | the stopping line of a cap or breaker                           | valid       | `stop-policy.ts`                       | the line names the cause                                                 | ADST-47                       |
| stop      | drain while a run is `launched`                                 | valid       | `loop-work.ts`                         | the run reaches `running`, is finished, the drain ends                   | ADLP-26                       |
| stop      | stop now while a gate runs in a lane                            | valid       | `exec-run.ts`                          | the group of the gate ends; the lane frees                               | ADX-11                        |
| stop      | drain while a gate runs                                         | valid       | `exec-call.ts`                         | the gate is not killed by the ctrl+c; it ends by itself                  | ADX-15                        |
| stop      | a third signal during stop now                                  | valid       | `loop-control.ts`, `stop-now.ts`       | exit 130 within 20 s, claims named                                       | ADLP-39, ADST-45              |
| stop      | a fourth signal                                                 | exceptional | `signal-listener.ts`                   | the process is killed (status 137)                                       | ADSG-19                       |
| stop      | `--stop` twice, or `--stop` after ctrl+c                        | valid       | `loop-control.ts`                      | the file is removed when read                                            | ADLP-41                       |
| stop      | `--stop` to a crashed runner or a reused pid                    | exceptional | the lock removes the stop file         | the next start works                                                     | AD-CLI-39                     |
| stop      | `--stop` with another home                                      | invalid     | `cli-modes.ts`                         | the line names the home                                                  | AD-CLI-42                     |
| stop      | the team STOP after a rotation of the sweep log                 | exceptional | `followSweepLog`                       | the STOP of the open log is read within one beat                         | ADSW-26                       |
| stop      | SIGTERM                                                         | exceptional | `signal-listener.ts`, `log.ts`         | drain; the console goes to the event log                                 | ADSG-20, ADL-06               |
| stop      | SIGHUP, the terminal closed                                     | exceptional | `console-guard.ts`                     | drain; no crash on a write error                                         | ADCG-01, ADSG-20              |
| stop      | `--once`                                                        | valid       | `stop-policy.ts`                       | one run for each slot                                                    | AD-CLI-18                     |
| stop      | the exit code of a stop with live claims                        | valid       | `exitCodeOf`                           | 0, each live claim named                                                 | ADST-17                       |
| recover   | markers unread at start, or a late beat unknown                 | exceptional | `ensureBeat`                           | the beat decides; a give-up ends the run as `ownership-unknown: <class>` | ADLP-28, ADLP-30              |
| recover   | GitHub fails at the START line                                  | exceptional | `loop.ts`                              | exit 4 before recovery                                                   | ADLP-43                       |
| recover   | a crash between the first state write and the START line        | exceptional | `loop-start.ts`                        | no crash END for a start that never posted                               | ADLP-14K, ADSW-29             |
| heavy     | the put-back of a moved live lane file                          | exceptional | `stale-take.ts`                        | the live file goes back by a link, or a third taker holds it             | HLN-14, HLN-15                |
| heavy     | a job hangs                                                     | exceptional | `exec-run.ts`                          | the job ends at its limit; the lane frees                                | ADX-11                        |
| sweep log | a beat edit in flight while the END posts                       | exceptional | `finishAll`                            | the start beat stops before the END                                      | ADLP-25                       |
| sweep log | the sweep log rotates during the run                            | exceptional | `followSweepLog`                       | START and END on the open log                                            | ADSW-26                       |
| modes     | the dry run promises "the checks before a claim"                | valid       | this file                              | the dry run runs the checks, the pick and the checks before a claim      | none                          |
| modes     | `--status` when no runner runs                                  | valid       | `cli-modes.ts`                         | a line says that no runner runs                                          | AD-CLI-47                     |
| claim     | an ambiguous claim post whose read-back fails each time         | exceptional | `ensureBeat`                           | the beat decides; no hang                                                | ADLP-29                       |
| beat      | beats fail for an hour                                          | exceptional | `beat.ts`, `loop-slot.ts`              | the run ends `ownership-unknown: outage`, director side                  | ADBT-12, ADLP-30              |
| beat      | the lease lapses while the beat is unknown                      | exceptional | `beat.ts`                              | no key; the model keeps working                                          | ADBT-13                       |
| beat      | the beat gave up while the slot is `ordered`                    | exceptional | `loop-slot.ts`                         | failed `ownership-unknown: <class>`                                      | ADLP-30                       |
| beat      | a lease of a claim recovered at start with an unknown late beat | exceptional | `ensureBeat`                           | as above                                                                 | ADLP-28                       |
| paused    | the continuation is refused                                     | exceptional | `continue-run.ts`, `loop-run.ts`       | that run ends `continue-refused: <why>`; the runner goes on              | ADPE-11, ADLP-32              |
| board     | a slow claim tick                                               | valid       | the claim task                         | the tick does not wait for the claims                                    | ADLP-35, ADLP-37              |
| tick      | a command works in child processes of their own groups (Nx)     | valid       | `process-tree.ts`                      | the hang check sees the work and does not end the command                | ADX-20                        |
| tick      | a deadline ends a command whose child left its group            | exceptional | `exec-run.ts`                          | the child ends with the command                                          | ADX-21                        |
| tick      | a deadline falls into the 0.5 seconds after a normal exit       | valid       | `exec-run.ts`, `exec-of.ts`            | nobody is signalled, the real exit comes back                            | ADX-22                        |
| stop      | the fourth signal while commands run                            | exceptional | `exec-force.ts`                        | each live group and its descendants are killed first                     | ADX-24, ADX-25                |
| hold      | six model failures in 30 minutes                                | exceptional | `breakers.ts`, `holds.ts`              | the runner hold `failed-runs`; no exit                                   | ADBX-01, ADBX-05              |
| hold      | six environment ends with one cause                             | exceptional | `breakers.ts`                          | the runner hold of that cause (`tracker-down` and others)                | ADBX-02                       |
| hold      | two gate faults of two items, or one fault only                 | exceptional | `breakers.ts`                          | `gate-tools`; one fault or one item holds nothing                        | ADBX-03, ADBX-04              |
| hold      | a due record whose probe passes, fails or throws                | valid       | `holds.ts`                             | lifted; or a longer wait; or a failed probe with the defect text         | ADHD-01, ADHD-02, ADHD-06     |
| hold      | a record from yesterday after a restart                         | exceptional | `loop-start.ts`, `holds.ts`            | due at the first tick; probed; lifted                                    | ADHD-14, ADHD-110, ADHD-111   |
| hold      | the clock jumps ahead of a probe time                           | exceptional | `dueHolds`                             | the record is due                                                        | ADBX-07, ADHD-15              |
| probe     | `tracker-down`, `credentials`, `permission`, `git-remote-down`  | valid       | `hold-probes.ts`                       | pass lifts; a failure keeps the hold                                     | ADHD-20..23                   |
| probe     | `gate-tools`, `runner-fault`, `disk-low`, `self-update`         | valid       | `hold-probes.ts`                       | the start check, the free space or a wait of one hour                    | ADHD-24..27                   |
| probe     | a late port, a port that throws, a token in the text            | exceptional | `hold-probes.ts`                       | `probe-late`; the defect text; the token cut out                         | ADHD-29, ADHD-30, ADHD-31     |
| fatal     | lost credentials, a 403 on the sweep log                        | exceptional | `holds.ts` (`fatalStep`)               | confirmed by its probe, then `credentials` or `permission`; no drain     | ADHD-40..46, CGS-01..08       |
| fatal     | a 403 on one item                                               | invalid     | `candidate-walk.ts`                    | that item is skipped, the walk goes on                                   | CPK-06, CPK-08                |
| core      | the core does not answer for 120 seconds                        | exceptional | `holds.ts` (`coreDownStep`)            | `core-down`; a new core id prepares the slots again                      | ADHD-50..55                   |
| state     | the state file cannot be written                                | exceptional | `holds.ts`, `state-cell.ts`            | `state-unwritable`; the new state stays in memory; the probe writes it   | ADHD-60, ADHD-61              |
| tick      | a step of the tick fails or throws                              | exceptional | `loop.ts`                              | `tick-step-failed`; four ticks of wait after three failures              | ADHD-62, ADHD-63              |
| team stop | the team STOP line                                              | valid       | `stop.ts`, `holds.ts`                  | `team-stop` with no drain; lifted when the line is gone                  | ADHD-70..76                   |
| park      | three model failures in a row in a slot                         | exceptional | `stop.ts` (`checkBreakers`)            | `parked: model-failures`; half-open after the wait                       | ADHD-80..84, ADHD-86          |
| park      | a defect twice in one run                                       | exceptional | `loop-contain.ts`                      | `run-defect` park with the first 100 characters                          | ADHD-85                       |
| park      | a start screen, a blocked dialog, a harness that stays          | exceptional | `session-kit.ts`, `holds.ts`           | the slot parks; no key is sent; the probe reads the screen               | ADPK-01..13                   |
| park      | three failed passes of a job slot                               | exceptional | `job-pass.ts`                          | `job-passes`; one pass after 60 minutes                                  | JPK-04..07                    |
| vendor    | a usage limit or provider errors in a run                       | exceptional | `holds.ts` (`providerStep`)            | `provider-limited` for that vendor only; lifted when no run waits        | ADHD-90..94                   |
| vendor    | two slots of one harness on a start screen                      | exceptional | `holds.ts` (`harnessScreenStep`)       | `harness-screen` for the harness                                         | ADHD-95..97                   |
| claim     | a hold or a park in the pick                                    | valid       | `candidate-holds.ts`                   | no claim in its scope; a probing record lets one slot through            | CPK-01..05, JPK-01..03        |
| report    | a hold starts or lifts                                          | valid       | `hold-report.ts`                       | a console line, an event, a label and the START words                    | ADHD-100..105                 |
| report    | a hold of four hours                                            | exceptional | `holds.ts` (`escalateOne`)             | one `NEEDS-HUMAN hold` comment; a failed post is tried again             | ADHD-106..109                 |
| start     | a recovered run with no target branch                           | exceptional | `loop-start.ts`                        | the branch of its worktree                                               | ADHD-114, ADHD-115            |
| stop      | the team STOP in a trusted comment                              | valid       | `stop.ts`                              | the runner drains                                                        | ADST-48, ADST-49              |
| state     | three starters at one stale lock                                | exceptional | `stale-take.ts`                        | one holder, the others exit 5                                            | ADF-100                       |
| state     | a hard link or a linked folder as the result file               | invalid     | `safe-read.ts`                         | refused as a link                                                        | ADF-97, ADF-98                |
