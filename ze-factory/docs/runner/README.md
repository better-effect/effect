# The spec of the runner

The runner (agent-director) does the mechanical work of a run. These files hold the rules that it follows. They moved here from `ai-sdlc/`, because a worker session does none of this work and no file on its path names them.

How to read them:

- "You" is the runner of one slot, unless a sentence says another subject.
- A code is written as an id in backticks, for example `tracker:create-claim` or `limits:beat`. Resolve it as `ai-sdlc/common-knowledge/codes.md` says: the part before the colon is a file, and the part after it is the key of a line in that file. An action that moved here from the setup files has no line there any more. Its line is in a file of this folder, as a line that starts with ``- `key`:``, for example in the section "Tracker actions of the runner for a claim" of `claims.md`. Search this folder for the key.
- A path that starts with `ai-sdlc/` names a process file that still holds a rule or a fact. The rows that the runner parses (the limits, the markers, the transition tables, the route files, the inputs file and the round number file) stay in `ai-sdlc/`.
- A file of this folder is not a process doc. The process-docs check does not read it.

The files:

- `ze-factory/docs/runner/claims.md`: the claim, the lease, the beat, the takeover, the release, the pick list and the checks before a claim. Package: `ze-factory/domain/claims`. The release is in `ze-factory/domain/director`.
- `ze-factory/docs/runner/pick-and-claim-scenarios.md`: the scenarios of the pick and the claim in nine steps, each with its kind, its code and its test. Step 10 is in `jobs.md`.
- `ze-factory/docs/runner/sessions.md`: the slots, the terminals, the start of a harness in the place of an order and its end. Package: `ze-factory/domain/sessions`. The exit keys are in `ze-factory/harnesses/`.
- `ze-factory/docs/runner/worktrees.md`: the worktree of a run, the scratch worktree, the prepare steps and the stand on the base. Package: `ze-factory/domain/worktrees`.
- `ze-factory/docs/runner/git-calls.md`: how a git call of the runner is built: the pin, the hardened words, the minimal environment, the config check, the network rules, the merge check and what the calls do not close. Package: `ze-factory/adapters/git`.
- `ze-factory/docs/runner/worktrees-scenarios.md`: each scenario of the worktree steps, the code that handles it and the test that proves it.
- `ze-factory/docs/runner/harnesses.md`: the contract of a harness plugin, the usable rule and the dialogs. Packages: `ze-factory/contracts/harness` and `ze-factory/harnesses/`.
- `ze-factory/docs/runner/sessions-scenarios.md`: each scenario of the start of a session, its dialogs, the usable rule and the telemetry self-check, with the test that proves it.
- `ze-factory/docs/runner/effects-and-writes.md`: the result file, the effects, the write of each effect, the ownership check before a write and the retry of a failed call. Package: `ze-factory/domain/effects`. The finish of a run is in `ze-factory/domain/director`.
- `ze-factory/docs/runner/gates.md`: the checks that run before a push. Package: `ze-factory/domain/gates`.
- `ze-factory/docs/runner/gates-scenarios.md`: each scenario of the gates, the code that handles it and the test that proves it.
- `ze-factory/docs/runner/work-order-scenarios.md`: each scenario of the work order, the code that handles it and the test that proves it.
- `ze-factory/docs/runner/process-routes-scenarios.md`: the steps of the process routes, the scenarios of each step and how each route ends.
- `ze-factory/docs/runner/telemetry-and-usage.md`: the trace note, the usage of a run and the telemetry self-check. Package: `ze-factory/domain/director`. The usage reader is in `ze-factory/adapters/telemetry`. The OTel setup is in `ze-factory/adapters/otel-setup`. `ze-factory/support/pricing` holds the price table and the cost function.
- `ze-factory/docs/runner/work-order.md`: the input files of a work order, the measurements that run before an order and the checks of a result file. Package: `ze-factory/domain/work-order`.
- `ze-factory/docs/runner/jobs.md`: the job lease, the team state and the sweep log. Package: `ze-factory/domain/jobs`.
- `ze-factory/docs/runner/report.md`: the report of the runs (`pnpm contribute --report`). Package: `ze-factory/domain/run-report`.
- `ze-factory/docs/runner/start-and-stop.md`: the flags and modes, the start checks, the tick, the owner and the deadline of each phase, the caps, the stop paths, the faults of a slot, the process groups, the sweep log lines, the exit codes and the scenarios. Packages: `ze-factory/apps/cli`, `ze-factory/domain/director`, `ze-factory/adapters/host-node`.
- `ze-factory/docs/runner/state.md`: the home folder, the lock, the state file, another main clone and the event log. Package: `ze-factory/adapters/host-node`.

The ports of the tracker:

- The contract `ze-factory/contracts/ports` splits the tracker into four ports. Each port has one concern. `TrackerPort` is the intersection of the four, so a wiring that holds the whole tracker still compiles.
- `IssueTrackerPort` (`ze-factory/contracts/ports/src/issue-tracker-port.ts`): the login, the issues, their labels, comments, dependencies and sub-issues, the search, the sweep log issue and the newest question number. The GitHub module is `githubIssues`.
- `ClaimRefsPort` (`ze-factory/contracts/ports/src/claim-refs-port.ts`): the refs of the claims on the host. It lists, creates and deletes them. The GitHub module is `githubClaimRefs`. It lists with git in the main clone and writes with the API.
- `PullRequestPort` (`ze-factory/contracts/ports/src/pull-request-port.ts`): the pull requests. It reads the snapshot, the threads, the decision and the log of a failed check. It opens a pull request, marks it ready, edits the body, posts and dismisses reviews, sets the verdict status, updates the branch and reruns checks. The GitHub module is `githubPullRequests`.
- `MergeQueuePort` (`ze-factory/contracts/ports/src/merge-queue-port.ts`): the state of the merge queue, the auto-merge and the enqueue. The GitHub module is `githubMergeQueue`.
- `ze-factory/adapters/tracker-github` builds the four modules with one `GhRun` and composes them in `trackerPort`. A second host replaces one module and keeps the other three.
- A function of a domain package takes only the ports that it uses. The director holds the whole `TrackerPort` and passes it on. The effects hold the whole `TrackerPort`, because the writes of an effect use all four ports.
- `ze-factory/contracts/ports/src/tracker-concerns.ts` lists the methods of each port. The spec `ze-factory/contracts/ports/test/tracker-concerns.spec.ts` fails when a method is in two ports. The type of the list fails to compile when `TrackerPort` gains a method that no port holds.
- `ze-factory/support/testkit` holds the contract kit of the ports (`trackerContractList`). The cases cover the valid, the invalid and the exceptional calls of each port. The fake tracker passes them. A second host runs the same cases with its own rig.
- `ze-factory/contracts/model/src/board.ts` copies the board types of `ze-factory/support/pick/src/model.ts`. Pick cannot import the model, because the boundaries let a support package import no model package. The spec `ze-factory/support/testkit/test/board-parity.spec.ts` fails to compile when the two sets of types drift.
- `PullRequestPort.endedPullOf(branch)` gives the newest closed or merged PR of the branch as an `EndedPull`, or `undefined` when the branch has no ended PR or an open PR of this repository. The query leaves out each PR from a fork (`isCrossRepository`) and each PR of an author that is not trusted. `IssueTrackerPort.issuesCreatedBy(login, since)` lists the issues that a login created since a time. The runner uses them for the end of a PR and for the read-back of `file-issue`.

The tuning keys of the config file (`ze-factory/config/ze-factory.json`):

- The decoder is `ze-factory/apps/cli/src/cli-config-tuning.ts`. A key that is absent takes its default. A value of the wrong type or below its lower bound stops the start with `the config file has no valid <dotted key>`. Each number is a whole number from 1 up (from 0 where a key says so). No key has an upper bound: the owner decides.
- The defaults are in `DEFAULT_TUNING` (`ze-factory/contracts/model/src/director-config.ts`).

| Key                                                                      | Default        | What it sets                                                                                                                                                                                |
| ------------------------------------------------------------------------ | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `maxWorkers`                                                             | none           | An own cap on the worker slots that run on one machine. A key that is absent sets no cap: the answer file decides the count. The questions of the start and the loop use it when it is set. |
| `breakers.environmentFailures.count`, `.windowMinutes`                   | 6, 30          | The runner holds the claims after this many environment failures in this window.                                                                                                            |
| `breakers.gateFaultsInRow`                                               | 2              | Gate tool faults in a row that hold the runner.                                                                                                                                             |
| `breakers.coreDownSeconds`                                               | 120            | How long the core may be down before the runner holds.                                                                                                                                      |
| `breakers.holdBaseSeconds`, `.holdMaxMinutes`                            | 60, 30         | The wait of a runner hold: it starts at the base, doubles and stops at the maximum.                                                                                                         |
| `breakers.vendorBaseMinutes`, `.vendorMaxMinutes`                        | 15, 120        | The same wait for a vendor hold.                                                                                                                                                            |
| `breakers.slotParkBaseMinutes`, `.slotParkMaxHours`                      | 15, 4          | The same wait for a parked slot.                                                                                                                                                            |
| `breakers.jobParkBaseMinutes`                                            | 60             | The first wait of a job slot that failed its passes.                                                                                                                                        |
| `breakers.holdEscalateHours`                                             | 4              | A hold that lasts this long is said again on the sweep log.                                                                                                                                 |
| `breakers.probeQuietMinutes`                                             | 30             | The quiet time between two probe lines of a hold.                                                                                                                                           |
| `earlierScratchFolders`                                                  | `[]`           | The earlier run folder roots below `.git`. The run standing reads `run-ended.json` there too, and the housekeeping removes old run folders there. The value is a list of folder names.      |
| `retention.runFolderDays`, `.failedRunFolderDays`, `.scratchKeepDays`    | 14, 30, 7      | The days that run folders stay (failed and blocked runs stay longer), and the days that a scratch worktree is kept before the housekeeping prune may take it.                               |
| `retention.eventsRotateMb`, `.eventsKeep`                                | 50, 5          | The size at which `events.jsonl` rotates, and the number of files that stay.                                                                                                                |
| `disk.minFreeGb`                                                         | 20             | Less free space than this starts the runner hold `disk-low`, and the housekeeping job runs its clean steps at once.                                                                         |
| `git.callSeconds`, `.fetchSeconds`, `.pushMinutes`                       | 60, 120, 30    | The limit of a git call, a fetch and a push.                                                                                                                                                |
| `gates.<name>.limitMinutes`, `.hangMinutes`                              | 120, 5         | The limit and the hang time of a gate. A gate with no entry takes the defaults. The file sets `preflight` to 120 and 15.                                                                    |
| `sessions.notReadySeconds`, `.startSeconds`, `.startTries`, `.endRounds` | 300, 120, 2, 2 | The times of the start and the end of a session.                                                                                                                                            |
| `tracker.callSeconds`                                                    | 60             | The limit of one tracker call.                                                                                                                                                              |
| `measureMinutes`                                                         | 10             | The limit of the measurements before a work order.                                                                                                                                          |
| `base.follow`, `.maxLagHours`, `.installOnMove`                          | true, 12, true | Whether the runner follows the base branch, how far it may lag, and whether it installs after the base moves.                                                                               |
