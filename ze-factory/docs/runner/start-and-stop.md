# The life of the runner: start, tick, stop

This file says how the runner starts, what one tick does, who owns each phase of a run, and how the runner stops. Packages: `ze-factory/apps/cli` (flags, start checks, modes), `ze-factory/domain/director` (the loop), `ze-factory/adapters/host-node` (exec, files, signals). The home folder and the files in it are in `ze-factory/docs/runner/state.md`.

## Platform

- The runner runs on macOS and on Linux. It needs herdr-core, a POSIX shell and `ps`. No Windows branch exists.
- Both time bounds of the runner use the wall clock: `--max-minutes` and the failure window of the breaker. A jump of the clock moves them by the size of the jump. The waits and the windows of the holds are clamped when the clock jumps: a wait that is longer than its maximum is due at once. The clock of Node that does not count a sleep of the machine is not used, because a person reads `--max-minutes` as a time on the clock.
- A clock jump is found by the gap of the wall clock minus the gap of the monotonic clock between two ticks. A gap over three ticks (45 seconds) logs the event `clock-jump` with `wallMs` and `monoMs`. A forward jump over the lease (30 minutes) makes the runner holds `environment`, `tracker-down` and `git-remote-down` due at once and clears the environment ends, in one write of the state. A hold wait that is longer than its maximum after a jump is due at once. The beats and the watch read the ownership again.
- The runner finds the Codex session of a run by the names of the folders `~/.codex/sessions/<year>/<month>/<day>`: the newest 31 day folders, newest first. It does no date math, so a folder of the local date is found.

## Flags and modes

- A run flag changes how the runner works. A mode flag makes the command do one other thing and exit: `--stop`, `--status`, `--report`, `--check-core`. Two modes at once are refused.
- A mode refuses each run flag. The run flags are `--setup`, `--dry-run`, `--once`, `--any-reviewer`, `--allow-unpriced`, `--first`, `--only`, `--states`, `--jobs`, `--space`, `--base-ref` (when not the default) and the four `--max-*` flags. The message is `<mode> takes no run flag: <flag>`. `--config` and `--hc` stay allowed. `--since` stays allowed with `--report`.
- `--first <n>` with an item that `--only` does not list is refused with `--first <n> is not in --only`. A refusal is a usage error, exit 2.
- `--once` ends the runner after one run for each slot of this start. A slot that a second start keeps from the first one counts the kept run as its one run.
- `--base-ref <ref>` pins the run. The clone stands on the sha of the ref that the runner pins at "go". The run never follows `origin/main` and never self-updates (see "Base and self-update").
- `--max-items n` ends the runner after n runs. `--max-items-per-slot n` ends it when each worker slot did n runs. `--max-minutes n` ends it after n minutes of this start. Each one is a drain: the runs that work end by themselves. A `--max-minutes` under one day prints the line `WARN --max-minutes <n> ends the runner after <n> minutes; a runner meant to work alone starts with no --max-minutes`, and a cap ends the supervisor too.
- `--max-prs n` opens no new pull request after n. With 0 the runner opens none. It does not stop: the runs that need no pull request go on, and a run that would open one ends without it.
- `--dry-run` takes the lock like a start, so it refuses to run while a runner runs (exit 5). It runs the checks of the machine, the pick and the checks before a claim. It prints the work orders that it would make. It writes nothing to the tracker, starts no session and does not move the clone.
- One runner runs for each home folder. A second runner on another home folder (`AGENT_DIRECTOR_HOME`) has its own lock and its own state. The two share the lanes of the heavy queue, so they never run more heavy jobs than the width allows.

## The start checks and go

1. The flags are parsed. A wrong flag is exit 2.
2. The config file and the harnesses are read, and the machine is checked: the gh login, the config of the main clone, the gate commands (`4c`), the harness versions and logins, the prices, the telemetry, herdr-core. A failed check prints a line `FAIL` with its fix and ends with exit 1.
3. The main clone is found from the folder where the command runs. A linked worktree of the clone works: the runner uses the main clone that git names.
4. The lock of the home folder is taken. A live holder gives exit 5 and the line that names the home folder, the pid and the lock file to remove when no runner runs. The stop file of an earlier runner is removed when the lock is taken.
5. The state file is read. An invalid file ends the start with exit 4 and a fix line. A state file of another main clone is refused only when it holds a run or a used session. An idle one is replaced, and the runner writes the event `state-replaced` with the repository and the clone that it replaced.
6. The summary is printed and the runner asks for "go". Input that ends before the answer is no "go": exit 3, and nothing moved. A restart (the supervisor started the child again) asks nothing: it reuses the saved answer and shows no "go" prompt.
7. After "go" the clone stands on the base ref (not in a dry run, and not when the clone has changed files). When the move changed `pnpm-lock.yaml`, `pnpm install` runs in the clone. When it changed a watched path, the start ends with exit 75 and the supervisor starts it again. The loop starts.

The runner frees the lock at each end of the command. A process that dies leaves a stale lock. The next start takes it over (see `ze-factory/docs/runner/state.md`).

## The tick

The loop runs one tick every 15 seconds (`TICK_MS`). A tick does these steps in this order:

1. Refresh the herdr-core view of the terminals.
2. Read the control input: the signals, the stop file, the caps and the breakers, and the stop order of the team. A stop that is due ends the tick.
3. Launch one task for each slot that has work (`prepareClaimed`, `sendFirst`, `watchRun`, `resume`). A slot task runs beside the tick and owns its slot until it ends.
4. Launch the claim task when a slot is free. The claim task claims the items, and its walk stops when a stop is due (`keepGoing`). A claim in flight completes. One claim task runs at a time and it has at most 5 minutes (`CLAIM_TICK_LIMIT_MS`).
5. Launch the job slots, the telemetry check and the start beat of the sweep log.
6. Check the health of herdr-core. A core that is down is a stop now.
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

## Caps and breakers

- A cap ends the runner by a drain: `--max-items`, `--max-items-per-slot`, `--max-minutes`.
- The breaker stops the runner at 6 failed runs in 30 minutes (`FAILED_LIMIT`, `FAILED_WINDOW_MS`). It stops the same way for a fatal class of a failure: `credentials-lost`, `permission-denied` and `runner-fault` (a push that fails with a refused config key of the main clone or a refused remote url, or a claim that a gate command cannot start for). It also stops when 2 runs in a row, over all slots, end with a cause that starts with `gate-tool-fault` (`GATE_FAULT_LIMIT`): the reason names the count. A run with another ending sets that count back to 0. The exit code is 4.
- A slot that fails 3 runs in a row (`SLOT_FAILED_LIMIT`) stops working. Another slot goes on. A new start resets the count.
- A first signal during a drain that a cap, a breaker or the team started prints one line that says the runner already drains. A second signal is a stop now.

## Stop paths

- First signal (`ctrl+c`, SIGINT): a drain. No new claim. Each run that works ends by itself. The line names the cause of the stop and says how many runs still work.
- Second signal: a stop now. Each run gets its exit keys, a release with the reason `stopped`, and the line names each claim that can still be live. The runner waits at most 120 seconds for each slot.
- Third signal during the stop now: the hurry end. The runner gives each step 5 seconds and the whole end 20 seconds. It exits 130 and names each claim that can still be live.
- Fourth signal: the runner prints a line to the error stream and ends every command that it runs. It sends SIGKILL to the process group of each live command and to each descendant of it, for at most 2 seconds. Then it kills its own process with SIGKILL. The shell shows exit status 137. The next start recovers the claims. This is the one place where the runner does not exit with a code of its own: the lint rule `node/no-process-exit` forbids `process.exit`.
- SIGTERM counts as a signal like SIGINT. SIGHUP does not stop the runner. A closed terminal sends it: the runner goes on, writes what it would print to the event log (event `console`), logs `sighup-ignored` once, and does not crash on a write error.
- A promise that is rejected with no handler does not stop the runner: it logs the event `crash-guard` with the kind `rejection` and a message of at most 300 characters. An exception that nothing catches ends the child, and the supervisor starts it again.
- `pnpm contribute --stop` writes the stop file with a drain order. `--stop now` writes a stop now. The runner reads the file at each tick and removes it at once. A start removes an old stop file when it takes the lock. A start that finds a live runner leaves the file alone.
- The stop order of the team: a line `STOP CONTRIBUTE` or `STOP CONTRIBUTE <prefix>` in the body of the sweep log issue or in a comment of a trusted person. The runner reads it at the start beat, from the open sweep log, so a rotation of the log does not hide it. It drains and holds.
- A stop now ends each command that runs, with its whole tree: SIGTERM, then SIGKILL after 5 seconds. A drain does not kill a running gate. The gate ends by itself and its lane frees when the command returns.
- A stop with live claims exits 0 and names each claim. A fault after the stop exits 4.

## Faults of a slot

- A slot task is contained. A failure or a throw of one task never stops the other slots. The run of that slot ends with the cause `defect: <text>`.
- The runner writes the state once more after each fault. When it cannot write the state, it stops with exit 4. This is the one fault that ends the runner.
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
- GitHub failing at the START line: the runner logs the event `start-line-later` and goes on with the recovery. It posts the line again every 5 minutes (the event `start-line-posted-later`). The start does not end.
- The slot start (`ensureSlots`) that fails with no state fault is tried again with waits of 5 seconds, 10 seconds and so on up to 5 minutes (the event `ensure-slots-retry`). A signal or the stop file during a wait ends the runner with exit 0 and the reason `drain`. When no slot is usable after the start, the runner warns once (`contribute: no slot is usable yet; the runner tries the starts again`) and goes on: the retry of the slot starts brings slots up. A fault of the knowledge read at the start still ends with exit 1, and the supervisor tries again.

## Supervisor and restart

- `pnpm contribute` is a supervisor. It starts the runner as a child process of the same program and starts it again when the child ends with no person's stop. It installs nothing outside the repository and the home folder of the runner: no launchd job and no system service.
- The child runs the code that is on disk in the main clone. A restart therefore runs the newest code.
- The supervisor ends with these child codes: 0 (a stop, a cap, `--once`), 5 (another runner runs) and 130 (a hurry end). The first child also ends the supervisor with 1, 2 or 3, because a person sits at the console and reads the line.
- Exit 75 (a newer runner) starts the child again after 2 seconds. Any other end, a code 4 or a crash by a signal, starts it again after 5 seconds. Each further end with no 30 minutes of life in between doubles the wait, up to 10 minutes. A child that lived 30 minutes resets the wait to 5 seconds.
- A person's stop ends the supervisor too. SIGINT and SIGTERM to the supervisor, and `--stop`, end it after the child ended. A signal during the wait ends the wait at once with exit 130. The supervisor forwards SIGTERM to the child once and never forwards SIGINT: the terminal sends it to both. SIGHUP is ignored by both.
- A restart asks nothing. It reuses `answer.json` and shows no `go` prompt. `--setup` is dropped from the first restart on.
- The supervisor writes the events `supervisor-start`, `supervisor-restart` (`restart`, `code`, `signal`, `waitMs`) and `supervisor-end` to the event log, and one line to the console at each restart.
- A mode flag (`--stop`, `--status`, `--report`, `--check-core`, `--dry-run`, `--help`) runs once with no supervisor.

## Base and self-update

- With `--base-ref` the main clone stays on the sha that the runner pinned at "go". That run never follows `origin/main`.
- Without `--base-ref` the clone follows `origin/main` (the setting `base.follow`). The runner fetches and looks at the clone on the first tick and then every 10 minutes.
- The clone moves only when no run reads it. A reader is a slot in the phase `finishing`, a job slot that is not free, or a worker slot with no worktree in the phase `ordered`, `launched` or `running`. The clone never moves when it has changed files. It never moves with `git reset --hard` or `git clean`.
- A clone that is behind for more than `base.maxLagHours` (12) hours starts the hold `base-move` on the runner. The claims wait. The event `hold-started` and one warning line say so. The clone moves as soon as no run reads it, and the hold ends with the event `hold-lifted`. A probe never lifts this hold.
- The watched paths are `selfPaths`, the limits, markers, tables, route files, models file, repository file, inputs file, round number file and `pnpm-lock.yaml`. When `origin/main` changed one of them since the start, the clone does not move. The runner starts the hold `self-update` (the evidence names the first 5 paths), says `self-update-drain` once and drains. The drain ends with exit 75. The runner moves the clone when it ends with 75 (the lockfile rule below applies), and the supervisor starts it again after 2 seconds on the new code. A restart asks nothing.
- A clone with changed files starts no self-update, because it could not move and the restart would loop. A run with `--base-ref` never self-updates.
- A run with `--base-ref` says `the main branch holds a newer agent-director` once, and again after 24 hours. The warning of a failed heal of the main clone repeats after 24 hours too, and the heal is tried again then. The runner fingerprint of the gate passes is computed again each hour.
- A start whose move at "go" changed a watched path ends with exit 75 at once, because the code that runs is older than the files. The supervisor starts it again. A restarted child that ends with 75 within one minute waits like a crash (5 seconds, then doubling), so a clone that cannot move cannot make a fast loop.
- A move that changes `pnpm-lock.yaml` at "go" runs `pnpm install --frozen-lockfile --prefer-offline` once in the main clone (the setting `base.installOnMove`). A failed install is one WARN line with the fix, and the start goes on.

## Exit codes

| Code | Meaning                                                                                                                       |
| ---- | ----------------------------------------------------------------------------------------------------------------------------- |
| 0    | A stop with no live claim, or with live claims that the line names. A dry run, a status, a report or a core check that ended. |
| 1    | A check of the machine failed and nothing started.                                                                            |
| 2    | Usage: a wrong flag, two modes, a mode with a run flag.                                                                       |
| 3    | No "go": the answer was no, or the input ended.                                                                               |
| 4    | A fault after "go", an invalid state file before go, or a breaker.                                                            |
| 5    | Another runner runs with this home folder.                                                                                    |
| 75   | A newer runner or newer process files on main: the runner drained. The supervisor starts it again.                            |
| 130  | A third signal during the stop now.                                                                                           |
| 137  | The shell status of a fourth signal (SIGKILL).                                                                                |

## Scenarios

The first column is the step of a run. A test id names the case that holds the row.

| Step      | Scenario                                                            | Kind        | Handled by                               | End state                                                                | Test id                       |
| --------- | ------------------------------------------------------------------- | ----------- | ---------------------------------------- | ------------------------------------------------------------------------ | ----------------------------- |
| flags     | `--max-prs 0`                                                       | valid       | `cli-usage.ts`                           | the runner opens no pull request and keeps working                       | AD-CLI-03, AD-CLI-51          |
| flags     | a mode flag with run flags                                          | invalid     | `flags.ts`                               | exit 2 with the flag named                                               | AD-CLI-44                     |
| flags     | `--first 5 --only 7`                                                | invalid     | `flags.ts`                               | exit 2                                                                   | AD-CLI-45                     |
| start     | cwd is a linked worktree                                            | valid       | `mainCloneOf`                            | the runner works on the main clone                                       | AD-CLI-48                     |
| start     | stdin is no terminal (piped go)                                     | valid       | `terminal.ts`                            | starts                                                                   | ADTM-04                       |
| start     | stdin closes before go                                              | exceptional | `summary.ts`                             | exit 3, nothing moved                                                    | AD-CLI-49                     |
| start     | ctrl+c before go                                                    | exceptional | Node default (no listener yet)           | exit 130; the next start takes the stale lock                            | ADF-17                        |
| start     | two starts take one stale lock at once                              | exceptional | `stale-take.ts`                          | one runner; the other gets exit 5                                        | ADF-16                        |
| start     | a stale lock whose pid now runs another process                     | exceptional | the fix line                             | exit 5 with "remove <home>/director.lock when no runner runs"            | AD-CLI-43                     |
| start     | a second runner on another home                                     | valid       | separate locks, shared lanes             | both run                                                                 | doc                           |
| start     | the state file is invalid before go                                 | invalid     | `director-files.ts`                      | exit 4 with the fix line                                                 | ADF-18                        |
| start     | `--dry-run` while a runner runs                                     | valid       | `cli.ts` lock                            | exit 5                                                                   | AD-CLI-50                     |
| state     | the main clone is behind `origin/main` and a run reads it           | valid       | `base-step.ts`                           | the clone stays; after 12 hours the hold `base-move` holds the claims    | ADBS-03, ADBF-06              |
| state     | the main clone is behind and no run reads it                        | valid       | `base-stand.ts`                          | the clone moves to `origin/main`                                         | ADBS-01, ADBF-05              |
| start     | a run with `--base-ref`                                             | valid       | `flags.ts`, `base-stand.ts`              | the clone stays on its sha; the loop never follows                       | ADBS-02, ADBF-10              |
| start     | the move at go changed `pnpm-lock.yaml`                             | valid       | `main-install.ts`                        | one `pnpm install` in the main clone; a failure is a WARN line           | AD-RST-11, AD-RST-13          |
| state     | `origin/main` changed `ze-factory/` or a process file               | valid       | `self-update.ts`                         | hold `self-update`, drain, exit 75, restart on the new code              | ADSU-01, ADSU-05              |
| start     | the move at go changed a watched path                               | valid       | `main-install.ts`                        | exit 75 at once; the restart asks nothing and goes                       | ADSU-08                       |
| state     | a self update with a clone that has changed files                   | exceptional | `self-update.ts`                         | no hold; the dirty clone line stays                                      | ADSU-07                       |
| state     | a self update with `--base-ref`                                     | invalid     | `self-update.ts`                         | nothing                                                                  | ADSU-04, ADSU-09              |
| restart   | a restarted child ends with 75 within a minute                      | exceptional | `supervisor.ts`                          | the wait doubles from 5 seconds                                          | AD-SUP-17                     |
| state     | the wall clock jumps forward over 30 minutes (sleep of the machine) | exceptional | `clock-jump.ts`                          | `clock-jump` logged; the environment, tracker and git holds are due now  | ADCJ-01, ADCJ-04              |
| state     | a Codex session in a folder of the local date                       | valid       | `session-directory.ts`                   | the session is found                                                     | CXS-05, CXS-06                |
| state     | unknown fields or not JSON                                          | invalid     | `director-files.ts`                      | exit 4 with the fix line                                                 | ADF-18                        |
| state     | a crash in the middle of a write                                    | exceptional | temp file and rename; tidy at the lock   | a whole file; dead temp files removed at the next lock                   | ADF-19                        |
| state     | power loss after the rename                                         | exceptional | `director-files.ts`                      | fsync before the rename; an empty file falls back to `state.json.bak`    | ADSF-02, ADSF-05              |
| state     | a state of another clone or repository                              | invalid     | `start-state.ts`                         | the start is refused with the clone named, when it holds a run           | AD-CLI-40, AD-CLI-41, ADLP-46 |
| state     | `events.jsonl` grows                                                | exceptional | rotation at the lock                     | at most about 100 MB; the report reads both files                        | ADF-20, AD-CLI-46             |
| state     | `runsDone` kept across starts                                       | invalid     | `loop-start.ts`                          | counts this start; a kept run counts 1                                   | ADLP-14J                      |
| tick      | the normal tick order                                               | valid       | `loop.ts`                                | written in this file                                                     | ADLP-01..07                   |
| tick      | a tick overruns on a slow claim                                     | exceptional | claim task                               | signals and other slots go on                                            | ADLP-35                       |
| tick      | an exec whose grandchild holds the pipe                             | exceptional | `exec-run.ts`                            | the exec ends at most 5.6 s after its limit or abort                     | ADX-11, ADX-14                |
| tick      | the clock jumps                                                     | exceptional | wall clock by design                     | the caps move by the jump                                                | none                          |
| tick      | a slot task fails or throws                                         | exceptional | `loop-contain.ts`                        | the run ends `defect:`; a second fault abandons it; the runner goes on   | ADLP-32, ADLP-34              |
| tick      | a slot task fails while the state file cannot be written            | exceptional | the probe of `loop-contain.ts`           | exit 4                                                                   | ADLP-33                       |
| caps      | `--once` or `--max-items-per-slot` on a second start                | valid       | `loop-start.ts`                          | one run per slot of this start                                           | ADLP-40, ADST-46              |
| caps      | `--max-prs n` reached                                               | valid       | the claim order and the effect check     | no new pull request; the runner goes on                                  | doc                           |
| caps      | a first ctrl+c during a cap, breaker or team drain                  | valid       | `loop-control.ts`                        | one line "the runner already drains"                                     | ADLP-42                       |
| caps      | the stopping line of a cap or breaker                               | valid       | `stop-policy.ts`                         | the line names the cause                                                 | ADST-47                       |
| stop      | drain while a run is `launched`                                     | valid       | `loop-work.ts`                           | the run reaches `running`, is finished, the drain ends                   | ADLP-26                       |
| stop      | stop now while a gate runs in a lane                                | valid       | `exec-run.ts`                            | the group of the gate ends; the lane frees                               | ADX-11                        |
| stop      | drain while a gate runs                                             | valid       | `exec-call.ts`                           | the gate is not killed by the ctrl+c; it ends by itself                  | ADX-15                        |
| stop      | a third signal during stop now                                      | valid       | `loop-control.ts`, `stop-now.ts`         | exit 130 within 20 s, claims named                                       | ADLP-39, ADST-45              |
| stop      | a fourth signal                                                     | exceptional | `signal-listener.ts`                     | the process is killed (status 137)                                       | ADSG-19                       |
| stop      | `--stop` twice, or `--stop` after ctrl+c                            | valid       | `loop-control.ts`                        | the file is removed when read                                            | ADLP-41                       |
| stop      | `--stop` to a crashed runner or a reused pid                        | exceptional | the lock removes the stop file           | the next start works                                                     | AD-CLI-39                     |
| stop      | `--stop` with another home                                          | invalid     | `cli-modes.ts`                           | the line names the home                                                  | AD-CLI-42                     |
| stop      | the team STOP after a rotation of the sweep log                     | exceptional | `followSweepLog`                         | the STOP of the open log is read within one beat                         | ADSW-26                       |
| stop      | SIGTERM                                                             | exceptional | `signal-listener.ts`, `log.ts`           | drain; the console goes to the event log                                 | ADSG-20, ADL-06               |
| stop      | SIGHUP, the terminal closed                                         | exceptional | `signal-listener.ts`, `console-guard.ts` | the runner goes on; the console goes to the event log; no crash          | ADSG-21, ADSG-22, ADCG-01     |
| stop      | `--once`                                                            | valid       | `stop-policy.ts`                         | one run for each slot                                                    | AD-CLI-18                     |
| stop      | the exit code of a stop with live claims                            | valid       | `exitCodeOf`                             | 0, each live claim named                                                 | ADST-17                       |
| recover   | markers unread at start, or a late beat unknown                     | exceptional | `ensureBeat`                             | the beat decides; a give-up ends the run as `ownership-unknown: <class>` | ADLP-28, ADLP-30              |
| recover   | GitHub fails at the START line                                      | exceptional | `loop.ts`, `start-retry.ts`              | the runner goes on and posts the line again within 5 minutes             | ADLP-43                       |
| recover   | a crash between the first state write and the START line            | exceptional | `loop-start.ts`                          | no crash END for a start that never posted                               | ADLP-14K, ADSW-29             |
| heavy     | the put-back of a moved live lane file                              | exceptional | `stale-take.ts`                          | the live file goes back by a link, or a third taker holds it             | HLN-14, HLN-15                |
| heavy     | a job hangs                                                         | exceptional | `exec-run.ts`                            | the job ends at its limit; the lane frees                                | ADX-11                        |
| sweep log | a beat edit in flight while the END posts                           | exceptional | `finishAll`                              | the start beat stops before the END                                      | ADLP-25                       |
| sweep log | the sweep log rotates during the run                                | exceptional | `followSweepLog`                         | START and END on the open log                                            | ADSW-26                       |
| modes     | the dry run promises "the checks before a claim"                    | valid       | this file                                | the dry run runs the checks, the pick and the checks before a claim      | none                          |
| modes     | `--status` when no runner runs                                      | valid       | `cli-modes.ts`                           | a line says that no runner runs                                          | AD-CLI-47                     |
| claim     | an ambiguous claim post whose read-back fails each time             | exceptional | `ensureBeat`                             | the beat decides; no hang                                                | ADLP-29                       |
| beat      | beats fail for an hour                                              | exceptional | `beat.ts`, `loop-slot.ts`                | the run ends `ownership-unknown: outage`, director side                  | ADBT-12, ADLP-30              |
| beat      | the lease lapses while the beat is unknown                          | exceptional | `beat.ts`                                | no key; the model keeps working                                          | ADBT-13                       |
| beat      | the beat gave up while the slot is `ordered`                        | exceptional | `loop-slot.ts`                           | failed `ownership-unknown: <class>`                                      | ADLP-30                       |
| beat      | a lease of a claim recovered at start with an unknown late beat     | exceptional | `ensureBeat`                             | as above                                                                 | ADLP-28                       |
| paused    | the continuation is refused                                         | exceptional | `continue-run.ts`, `loop-run.ts`         | that run ends `continue-refused: <why>`; the runner goes on              | ADPE-11, ADLP-32              |
| board     | a slow claim tick                                                   | valid       | the claim task                           | the tick does not wait for the claims                                    | ADLP-35, ADLP-37              |
| tick      | a command works in child processes of their own groups (Nx)         | valid       | `process-tree.ts`                        | the hang check sees the work and does not end the command                | ADX-20                        |
| tick      | a deadline ends a command whose child left its group                | exceptional | `exec-run.ts`                            | the child ends with the command                                          | ADX-21                        |
| tick      | a deadline falls into the 0.5 seconds after a normal exit           | valid       | `exec-run.ts`, `exec-of.ts`              | nobody is signalled, the real exit comes back                            | ADX-22                        |
| stop      | the fourth signal while commands run                                | exceptional | `exec-force.ts`                          | each live group and its descendants are killed first                     | ADX-24, ADX-25                |
| stop      | the team STOP in a trusted comment                                  | valid       | `stop.ts`                                | the runner drains                                                        | ADST-48, ADST-49              |
| state     | three starters at one stale lock                                    | exceptional | `stale-take.ts`                          | one holder, the others exit 5                                            | ADF-100                       |
| state     | a hard link or a linked folder as the result file                   | invalid     | `safe-read.ts`                           | refused as a link                                                        | ADF-97, ADF-98                |
