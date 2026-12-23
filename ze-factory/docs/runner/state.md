# The state of the runner: home folder, lock, state file, event log

This file says what the runner keeps on disk between ticks and between starts. Packages: `ze-factory/adapters/host-node` (the files, the lock, the tidy), `ze-factory/contracts/model` (the shape of the state), `ze-factory/apps/cli` (the checks at the start). The life of the loop is in `ze-factory/docs/runner/start-and-stop.md`.

## The home folder

- The home folder is `~/.better-effect/agent-director`, or the folder that `AGENT_DIRECTOR_HOME` names. Nothing of it is in the repository.
- It holds five files: `state.json`, `director.lock`, `events.jsonl`, `stop` and `answer.json`. The folder and each file are private to the user.
- One runner runs for each home folder. Two runners on one machine use two home folders.
- Each line that names a home folder for the person (`--stop`, `--status`, the refusal of a second runner) names the folder that is in use.

## The lock

- A start takes the lock by writing its pid to `director.lock`. A start that finds a live pid in the file ends with exit 5. The line names the home folder, the pid and the file to remove when no runner runs: `remove <home>/director.lock`.
- A lock whose pid is not alive is stale. A start takes a stale lock over under a take guard: it makes the file `director.lock.taking` with its pid, and only the holder of that guard may remove the lock file. The holder reads the lock again, removes it only when it still holds the stale text, and drops the guard. It never moves a lock that a live start made. Then the start claims the empty path, and the file system lets one starter create it. Of three starters at one stale lock, one holds it and the others get exit 5. A guard of a dead start is removed by the next start.
- A pid can be reused by another process. The runner then sees a live lock that no runner holds. The fix line says what to do: remove the lock file when no runner runs.
- A start removes the stop file of an earlier runner when it takes the lock. A start that fails to get the lock leaves the stop file alone.
- Each end of the command frees the lock. A killed process leaves a stale one.
- At the lock the runner also tidies the home folder: it removes the temp files of dead processes and rotates a large event log (see "The event log").

## The state file

- `state.json` holds the repository, the main clone, the base ref, the login, the machine and the prefix, the start id, the start sha, the caps and the counters, the cooldowns, the hold, the holds, the sweep log issue and its comment ids, and one record for each slot with its run.
- The file has a version. The runner reads versions 2 and 3 and writes version 3. A file of an older version or of a newer one is refused with a message and a fix line.
- A file that is not JSON, that holds a field the runner does not know or that misses a field is invalid. The start ends with exit 4. The line ends with the fix: `remove <file> once no runner runs`. The runner never repairs a state file.
- The runner writes the file whole: it writes a temp file and renames it. A crash in the middle of a write leaves a temp file and the old state. The runner does not call fsync, so a power loss after the rename can leave an empty file. That file is invalid and gives the same fix line.
- A temp file of a dead process is removed at the next lock.

What a new start keeps, for the same repository and the same main clone:

- the cooldowns (a failure count older than the failure window is reset),
- the hold,
- the holds (the runner holds are due at once, and the holds `self-update` and `base-move` are dropped),
- the sweep log issue,
- each slot record with its run, its session and its claim, so the start can recover it.

What a new start resets:

- the counters `runs` and `prsOpened`. The windows `failedAt`, `environmentEnds` and the gate fault count stay, and their windows trim them,
- the caps (they come from the flags of this start),
- the start id, the start time and the start sha,
- `failedInRow` and `stuckInRow` of each slot,
- `runsDone` of each slot: 1 for a slot that keeps a run, 0 for a slot with no run,
- the two comment ids of the sweep log, so a crash before the START line of this start closes no start that did not post.

## Holds

- `holds` is an optional list in `state.json`. A state with no `holds` field is valid and means no hold.
- A record has a scope (`runner`, `vendor:<vendor>` or `slot:<slot>`), a cause, `since`, `attempt`, `nextProbeAt`, `probing`, `evidence` and `escalatedAt`. One record exists for each scope and cause.
- The causes and the rules are in `docs/runner/start-and-stop.md`, the section "Caps, breakers and holds".
- A hold survives a restart. A start with the same repository and main clone keeps it, clears `probing`, and sets `nextProbeAt` to now for a runner hold.
- A start that finds a recovered run with no `targetBranch` takes the branch of its worktree as the target branch.
- When the state file cannot be written, the runner keeps the new state in memory and starts the hold `state-unwritable` until a write works.

## Another main clone

- A state file that names another repository or another main clone is not the state of this start.
- When that file holds a run or a used session, the start is refused. The line names the clone, the file and the fix: start in that clone, remove the file once no runner of that clone runs, or set `AGENT_DIRECTOR_HOME` to another folder.
- When the file holds no run and no used session, the start replaces it and prints nothing. The loop writes the event `state-replaced` with the repository and the clone that it replaced.

## The event log

- `events.jsonl` holds one JSON object on each line: the events of the runner and, after a signal that closes the terminal, the lines that it could not print (event `console`).
- At the lock, a log that is larger than 50 MB (`EVENTS_ROTATE_BYTES`) is renamed to `events.1.jsonl`. The runner keeps one rotated file. The two files hold at most about 100 MB.
- `pnpm contribute --report` reads `events.1.jsonl` first and then `events.jsonl`, so a rotation loses no run of the window. A line that cannot be read is counted as unreadable and does not stop the report. The report is in `ze-factory/docs/runner/report.md`.
- A secret never goes into the log, the state file or a comment.
