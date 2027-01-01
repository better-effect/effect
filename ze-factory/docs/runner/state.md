# The state of the runner: home folder, lock, state file, event log

This file says what the runner keeps on disk between ticks and between starts. Packages: `ze-factory/adapters/host-node` (the files, the lock, the tidy), `ze-factory/contracts/model` (the shape of the state), `ze-factory/apps/cli` (the checks at the start). The life of the loop is in `ze-factory/docs/runner/start-and-stop.md`.

## The home folder

- The home folder is `~/.better-effect/agent-director`, or the folder that `AGENT_DIRECTOR_HOME` names. Nothing of it is in the repository.
- It holds these files: `state.json`, `state.json.bak`, `director.lock`, `events.jsonl`, `stop`, `resume.json`, `recovered.json`, `cleanup-place.json` and `answer.json`, and the folders `runs-private` and `jobs`. `jobs/` holds the files of the detached heavy jobs (`docs/runner/start-and-stop.md`, the section "Detached heavy jobs"). The folder and each file are private to the user.
- `runs-private/<run id>/` holds the notes that a start trusts about a run: `prepare-done.json`, `requests-done.json`, `follow-pending.json` and `scratch-worktrees.jsonl` (`privateFolderOf` in `ze-factory/contracts/model/src/model.ts`). A session can write into its run folder, so a note there can be forged. The runner gives no session a place whose writable folders hold `runs-private` or lie in it (`ze-factory/domain/director/src/wiring-place.ts`). The housekeeping removes the private folder of a run together with its run folder.
- One runner runs for each home folder. Two runners on one machine use two home folders.
- Each line that names a home folder for the person (`--stop`, `--status`, the refusal of a second runner) names the folder that is in use.

## The lock

- A start takes the lock by writing its pid and its start time to `director.lock`, as `<pid> <start>` (the start time is the output of `ps -o lstart=`). A start that finds a live pid in the file ends with exit 5. The line names the home folder, the pid and the file to remove when no runner runs: `remove <home>/director.lock`.
- A lock whose pid is not alive is stale. A start takes a stale lock over under a take guard: it makes the file `director.lock.taking` with its pid, and only the holder of that guard may remove the lock file. The holder reads the lock again, removes it only when it still holds the stale text, and drops the guard. It never moves a lock that a live start made. Then the start claims the empty path, and the file system lets one starter create it. Of three starters at one stale lock, one holds it and the others get exit 5. A guard of a dead start is removed by the next start.
- The lock holds the pid and the start time of the runner. A reused pid has another start time, and the next start takes the lock over. A lock of the old form (the pid alone) and a start time that `ps` cannot read keep the rule of the pid alone: the runner then sees a live lock that no runner holds, and the fix line says what to do: remove the lock file when no runner runs.
- A heavy lane file holds the start time of its holder in the field `start`. A lane is stale when its holder is dead, when its start time differs, or when its beat is older than ten times the stale limit. A holder that wakes from a sleep keeps its lane.
- A start removes the stop file of an earlier runner when it takes the lock. A start that fails to get the lock leaves the stop file alone.
- Each end of the command frees the lock. A killed process leaves a stale one.
- At the lock the runner also tidies the home folder: it removes the temp files of dead processes and rotates a large event log (see "The event log").

## The state file

- `state.json` holds the repository, the main clone, the base ref, the login, the machine and the prefix, the start id, the start sha, the caps and the counters, the cooldowns, the hold, the holds, the sweep log issue and its comment ids, and one record for each slot with its run.
- A run in the finishing pool has the optional field `pooledAt`, the time when its result was accepted. A run is in the pool only when its slot is in the phase `finishing` and the field holds a time. A start keeps the field and goes on with the finish. A runner from before the field refuses a state file that has it. So a person who goes back to such a runner first sets `finish.holdSlot` to `true` and lets the runs with the field end.
- `lastWorkingAt` of a run is null while its session works. When the session shows the status `error`, the field holds the time of the error. A restart reads it, so the wait of a dead session goes on. The field is as old as the state file, so an older runner reads a file that has it.
- The file has a version. The runner reads versions 2, 3 and 4 and writes version 4. A file of an older version or of a newer one is refused with a message and a fix line. Version 4 adds optional fields only: `infraWaits`, `generateFailures` and `pooledAt` of a run, and `issue` of an environment end. A runner that writes version 3 refuses a version 4 file and names the newer runner. It does not read the file as broken and does not start from the backup. So a rollback to such a runner needs `state.json` and `state.json.bak` deleted once no runner runs.
- A file that is not JSON, that holds a field the runner does not know or that misses a field is invalid. The runner never repairs a state file.
- The runner writes the file whole. It writes a temp file, syncs it to the disk (fsync), renames the old `state.json` to `state.json.bak` when it exists, and renames the temp file to `state.json`. A crash in the middle of a write leaves a temp file and a whole old state, or no `state.json` and a whole `state.json.bak`. A write that fails (the sync, the backup or the rename) leaves the old file in place.
- With the key `stateFile.offLoop` the temp file is written and synced beside the event loop, so the other slots go on while the disk works. The two renames stay as they are. The order of the writes and the rules for a failed write do not change. A write that began runs to its end, also when the runner stops. The data of 2026-12-26 showed the reason: a sync took 68 ms in the mean, and in the worst minute 18 writes held the loop for 34 seconds.
- The read falls back to the backup when `state.json` is missing, empty, not JSON or invalid, and `state.json.bak` is valid. The runner then logs the event `state-restored` with the problems of the main file. A file of another version is refused with its own line and no fallback.
- When both files are invalid, the start ends with exit 4. The line names both files and ends with the fix: `remove <file> and <backup> once no runner runs`. Under the supervisor this repeats with a growing wait until a person fixes it. A person who resets the state removes both files: a missing `state.json` with a valid backup is restored.
- A temp file of a dead process is removed at the next lock.

What a new start keeps, for the same repository and the same main clone:

- the cooldowns (a failure count older than the failure window is reset),
- the hold,
- the holds (the runner holds are due at once, and the holds `self-update` and `base-move` and a vendor hold with the evidence `agent-error` are dropped),
- the sweep log issue,
- each slot record with its run, its session and its claim, so the start can recover it.

What a new start resets:

- the counters `runs` and `prsOpened`. The windows `failedAt`, `environmentEnds` and the gate fault count stay, and their windows trim them,
- the caps (they come from the flags of this start),
- the start id, the start time and the start sha (a reload without a restart sets the start sha too),
- `failedInRow` and `stuckInRow` of each slot,
- `runsDone` of each slot: 1 for a slot that keeps a run, 0 for a slot with no run,
- the two comment ids of the sweep log, so a crash before the START line of this start closes no start that did not post.

## Holds

- `resume.json` is written by a resume stop (`ze-factory/domain/director/src/resume-file.ts`). It holds the start id of the runner that stopped, the time of the stop, the end of each pause of the tracker by its rate limit bucket (`pausedUntil`) and the places in the heavy queue, the first one first (`queue`: `slot`, `issue`, `kind`, `label`, `since`, `passed`, `leftAt`). An entry of `queue` with a wrong or missing field is left out. It is a file of its own because a runner refuses a field of `state.json` that it does not know. A file whose start id is not the start id of `state.json` is old and is ignored.
- `recovered.json` holds the last time at which a runner had its claims recovered and its loop running (`ze-factory/domain/director/src/recovered-file.ts`). The loop writes it at its first tick and then every 5 minutes. A start reads it before it holds the claims.
- `cleanup-place.json` holds the place of the cleanup in its list of worktrees ([worktrees.md](worktrees.md), "The cleanup job"). It is safe to delete: the cleanup then begins at the first name.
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
- Each event has the time `at`, the version `v` (2) and the name `event`. An event of a slot that holds a run also has `runId`, `issue` and `state`; the director adds them in one place (`ze-factory/domain/director/src/run-log.ts`), and it writes `run-started` with the harness and the model before the first event of a run. The schema is `ze-factory/contracts/model/src/event-log.ts`. A line without `v` is an older line and stays readable.
- A log that would pass 50 MB (`retention.eventsRotateMb`) is rotated before the next line is appended, while the runner runs and at the lock. The runner renames `events.(k-1).jsonl` to `events.k.jsonl` from the top down and then `events.jsonl` to `events.1.jsonl`. It keeps `retention.eventsKeep` (5) rotated files, so the folder holds at most 6 event files. The oldest file is replaced by the one before it. A rename that fails does not stop the append.
- `pnpm contribute --report` reads the rotated files from the oldest to the newest and then `events.jsonl`. It skips a rotated file whose last change is older than the window, and the files older than that one. So a rotation loses no run of the window. A line that cannot be read is counted as unreadable and does not stop the report. The report is in `ze-factory/docs/runner/report.md`.
- A secret never goes into the log, the state file or a comment.
- The log masks a secret as `***` before it writes an event or prints a line. It masks each value whose key names a key, a token, a secret or a password, at any depth, and a token that stands in a property name. It also masks the text fields of an event, such as `slot` and `runId`, and the line that reports a failed write. It also masks a token inside a text: a GitHub token, a model key, a bearer value, the password of a URL, a value such as `X_API_KEY=...`, also in quotes, a named secret in JSON text and an `x-api-key` header. Code: `ze-factory/domain/state/src/log-mask.ts`. The shapes of a token are in one function, `withoutTokens` in `ze-factory/contracts/model/src/token-text.ts`. The evidence of a hold uses the same function.

## Retention

- A housekeeping job runs every 10 minutes while the runner does not drain. The first pass starts at the first tick of the loop and runs beside the claims.
- Once an hour the job removes the run folders past their retention. A run folder is a folder under `<main clone>/.git/<scratchFolder>/` that holds a `run-id` file, at most four levels below that root.
- The job looks in `scratchFolder` and in each folder of `earlierScratchFolders` (config key, folders below `.git`; the repository lists `ai-sdlc-scratchpad`, where the runs before the move to `.worktrees/runs` have their run folders).
- A run folder goes when it is older than `retention.runFolderDays` (14). A folder whose `ending.json` names the outcome `failed` or `blocked` goes after `retention.failedRunFolderDays` (30). The age is the newest change time of the files in the folder. A garbled `ending.json` counts as not failed.
- With a run folder the job removes the private job folder of that run, `<home>/jobs/<run id>/`, first. When that fails, the run folder stays for the next pass.
- The job never removes the run folder of a run that the state holds. It never removes a run folder that holds a `scratch-worktrees` folder with a `.git` entry inside. That legacy scratch worktree belongs to a person.
- A removal is logged as the event `run-folder-removed` with the folder, the mark `failed` and the age in days. One `housekeeping` event ends each pass. Its `steps` field gives the milliseconds of each step that ran.
- The step `branches` deletes no branch. It counts the local branches and the branches merged into the base ref, and logs the two numbers.
- The step `wip-branches` runs in a full pass when the config key `wipPush` is on (`ze-factory/domain/director/src/wip-sweep.ts`). It lists the branches `wip/<issue>` of the remote and deletes the branch of each closed issue. A name such as `wip/feat/x` is no branch of an issue and stays. The branch of an issue with a live run of this runner stays. One pass reads at most 50 issues, and the next pass goes on after the last one. The events are `wip-branch-deleted` and `wip-branch-kept`. A read that fails keeps the branch for a later pass.
- The step `clone-care` keeps the main clone fast (`ze-factory/domain/director/src/clone-care.ts`, `ze-factory/adapters/git/src/git-care.ts`). It runs in a full pass, first an hour after the start and then every `cloneCare.everyHours` hours. A pass with low disk space skips it. The runner turns the automatic git upkeep off for its own calls, so this step does that work.
  - It deletes the local branches that match `cloneCare.mergedBranches`, that no worktree has checked out, whose last commit is in the base ref and is older than `cloneCare.mergedBranchDays` days. The delete names the commit that was read. When one of the branches moved, git deletes none of them, and the next run tries again. A branch with a commit of its own, `main`, `master`, the default branch and the branches of the runs that the state holds always stay. The runner cannot see that a branch belongs to a runner with another home when no worktree has it checked out. For this reason the repo file names no pattern, and the step deletes no branch until a person adds one.
  - Then it runs `git maintenance run` with the tasks `commit-graph`, `loose-objects`, `incremental-repack` and `pack-refs`. The loose objects are packed in a first call, because the repack fails in a clone that has no pack. None of them removes an object that nothing points to.
  - The event `clone-care` holds the number of the deleted branches and the milliseconds. The event `clone-branches-removed` comes right after the delete and names each deleted branch with its last commit, at most 100 in one event. `git branch <name> <sha>` brings a branch back. The time is also in `steps.cloneCare` of the `housekeeping` event.
- The keys are in the table of `ze-factory/docs/runner/README.md`.
