# Runner: gates

Package: `ze-factory/domain/gates`. It does the checks that run before a push.

## The local preflight

- Before every push, the runner runs the local preflight from `ai-sdlc/common-knowledge/gates/gates.md`: the affected projects and the repository gates, as PR CI runs them. It does not push a branch that fails it. A worker runs no gate for it: the runner sends each failure back as a follow-up. At RED, the new cases fail on the stubs by design: the preflight passes when only the expected failures of the hand-off fail. RED also runs the type check, the lint and the build of the affected projects, the clean-room check, the test-scope check and the vocabulary check (`ai-sdlc/common-knowledge/commands/red-scope-check.md`). GREEN also runs the clean-room check and the vocabulary check. In the config, a word of the clean-room command that starts with `{present}` names a folder that the check scans only when the worktree holds it: the runner leaves the word out when the folder is absent.
- Before a RED push, the runner runs the affected and repository gates, then check RED scope against the RED head and the approved `red-files` block.
- The runner keeps the claim alive while it runs. A run is hung only when no process of its tree changes in two lists of the tree 5 minutes apart: no new process id and no change in the time of any process.
- The runner runs the preflight in a shell without the token of `tracker:export-token`: a spec of the push checks (`PC-RED-06`) fails when the token is set.
- A spec file can time out in the preflight while the machine is under load, also with the message `Worker did not start within <n>ms`, or a case of a lint spec whose spawned linter ends with `ETIMEDOUT`. The runner reruns only the files that timed out in the group `affected`, each alone. It never reruns for another group, so a changed-lint line that holds `ETIMEDOUT` cannot turn a failed `repository` group into a pass. A file that passes alone passes the gate: the cause was the load. A file that fails alone fails the gate, and the runner sends a follow-up: the failure is real, so fix it like any other failure. A rerun replaces no other part of the preflight.
- The red check reads the failures of the group `affected` from `.nx/preflight-logs/affected.log` of the worktree. When that file is missing, it reads the tail that the preflight printed. The gate reads three formats of a failing spec: the heading `### [F<nn>] <spec> :: <title>` of the rstest report, the line `"testPath": "<spec>"` of its details, and a line with `FAIL`, `failed` or a cross mark that names a `.spec.ts` file. A tail that is cut off may hold only the `"path"` of a candidate file: the gate reads those paths only when no other format names a spec. A timeout is a line with `Worker did not start within`, `ETIMEDOUT` or `test timed out in`. The spec of a timeout is the spec on that line, or else the spec of the failure block that holds the line.
- A failing spec that no RED commit changed fails the gate. The follow-up names it. A failed test task, that is a task with the target `test`, `test-<name>` or `e2e`, whose own output in the log names no failing spec fails the gate too, and the follow-up names the task. When the log names no failing spec and no such task, the group failed for a reason that the gate cannot read: the gate fails with `the group affected failed and its log names no failing spec`. The gate never passes on a failure that it cannot read.
- The rerun of the specs that timed out settles the group only when all failures of the group are timeouts. Another failing spec, a failed test task with no spec, or a failed task of another target (for example `lint`) keeps the group failed, even when the timed-out spec passes alone.
- Why. In the red run of #391 the 9 timeouts of `check-red-scope-plan.spec.ts` and the one of `test/report-speed.spec.ts` stood in the report as headings, and the old reader looked only for lines with `FAIL`, so the gate passed 10 failures outside the RED files. In a run of the `cli` project the e2e spec `[CO-01]` failed the same way. The rerun had the same blind spot, because a timeout of the report is the message `test timed out in 60000ms`.
- Before the effect `push`, fetch the PR branch and compare its head with the base of the run. Another run can push the same fix while the run works, for example a merge of main that clears a failed check. When the remote head already holds the fix, make no new commit: run the gates on the remote head, and hand off with its sha.
- In a test run of a plan measure or of a throwaway GREEN, rerun the files that timed out with `build:test-files-with-node` in the same way.

## The test-scope check

- The runner runs the check at each RED push. It gives the gate the approved red-files list of the plan. The script reads that list only when `GITHUB_TOKEN`, `GITHUB_REPOSITORY`, `GITHUB_HEAD_REF` and `PR_BODY` are set. The action `build:red-scope-check-with-plan` sets all four in one command: it is the form for a person.
- When the branch does not hold the newest main (`vcs:holds-newest-main` exits 1), run the check from the main checkout on `origin/main` (`vcs:stand-on-main`): the check only reads files, so it needs no worktree. Give it the same RED commit.
- The check uses the newest verdict of the issue that has a line that starts with `stage=plan-review`. When the approving verdict has no such line, add it to that verdict: edit the comment with `tracker:edit-comment` and put the line below `ROUND:`, with the round, reviewer, models and sha that the verdict names. Change nothing else in the verdict. A worker cannot edit a comment, so a worker asks a person.

## The build cache of a clone

All worktrees of one clone share one build cache, `<main repo>/.nx/cache`. The build tool keys an entry on the input files, so a hit in a second worktree means the same inputs already passed. One agent tool sets the cache directory by itself. In any other tool, set it by hand before the first command of the build tool, `build:build-lint-plugin` included:

- `build:set-cache-directory`

Claude Code sets it through the `SessionStart` hook in `.claude/settings.json`. Codex, Gemini and a plain shell do not. The runner sets it for each session, each gate and each prepare step.

- A command of the runner gets `FORCE_COLOR=0` and never `NO_COLOR`. Nx sets `FORCE_COLOR` for its tasks, and Node prints a warning into stderr when both are set: that warning fails a spec that compares stderr.

## The heavy queue

- The runner has one heavy queue (`ze-factory/domain/heavy-queue`). A heavy command waits there for its turn before it starts. A heavy command is one that the caller marks as heavy with the flag `heavy` of the exec input. A command without the flag is heavy when it is a `pnpm` command or a rerun of the specs that timed out: the prepare steps and the plan measures use that name rule.
- The runner adds the wait of each heavy job to its run. The trace shows the sum in `heavy-wait-s`. `gates-s` is the time in the gates without that wait.
- The gates, the prepare steps and the plan measures of all slots use the same queue. Each gate marks its own commands. The gates `clean-room`, `vocabulary`, `preflight` and `red-lint-types` and the rerun of the specs that timed out are heavy. The git commands of the gates and the red-scope check are marked as not heavy and never wait. Self-check never waits.
- The queue has two groups of jobs, and each group has its own lanes. The long group holds the jobs of the gates that the list `heavyQueue.longGates` of the config names. The list is `["preflight"]` by default, and it holds names of gates. The short group holds every other job: all prepare jobs and all gates that the list does not name. A job of one group never waits for a job of the other group.
- The caller names the gate of each gate command in the field `gate` of the exec input. The rerun of the specs that timed out carries the name `preflight`. A command with no gate name, such as a prepare command, is short. The queue never reads the gate name from the label of the log.
- The reason is the cost of one line. In a live run, one preflight ran 1,200 seconds. Three prepare jobs behind it waited 881, 654 and 346 seconds, and each of them then ran 3 to 6 seconds. About 31 slot minutes went to the wait. Of all recorded jobs, the preflight had a median of 46 seconds and a maximum of 1,425 seconds. Every other job had a median of 1 to 7 seconds and a maximum of 36 seconds. The short gates `red-lint-types` and `clean-room` waited behind a preflight as well.
- The cost of the split is that a short job can run beside a preflight and slow it a little. The short jobs are short, so the preflight pays little.
- The key `heavyQueue.width` (1 by default) is the width of the long group. With the width 1, no two preflights of the runner run at the same time. Two preflights at the same time make specs time out. The key `heavyQueue.shortWidth` (a whole number from 1 to 8, 1 by default) is the width of the short group. A list may be empty: then every job is short. A config file without a key gives the default of that key.
- One run still runs its gates one after the other. Only the lanes differ.
- Jobs of one group start in the order in which they arrive. A slot has one running job at a time. The next command of a slot goes to the back of the line.
- Another runner home on the same machine takes its turn through the lane files in `~/.better-effect/heavy-lanes`. A lane file holds the pid of the holder, a random token and the time of the last heartbeat.
- The long lanes are the files `lane-0.json`, `lane-1.json` and so on. The short lanes are the files `short-lane-0.json`, `short-lane-1.json` and so on. Two runners share the width of each group through its own files.
- An older runner knows only the files `lane-N.json` and puts all its jobs there. A new long job waits for an old job of any kind, and an old job waits for a new long job. A new short job does not see the old files, so it can run beside an old job of any kind, and two short jobs of an old and a new runner can run together. An old runner never reads the new files, so they do not break it.
- The holder refreshes the heartbeat every 30 seconds while its job runs. A lane is free when the pid is not alive or the heartbeat is older than 2 minutes. The heartbeat catches a pid that another process reuses.
- A taker takes a free lane over with one atomic rename of the lane file. Only one taker wins the rename. A taker that finds another text in the renamed file than the text it judged free puts the text back and takes nothing.
- A release removes the lane file only when the token in it is the token of the releaser.
- When the lane folder cannot be written, the director warns once and the jobs run without a lane.
- The queue logs the events `heavy-queued`, `heavy-started`, `heavy-ended` and `heavy-dropped`. The event `heavy-ended` has the `kind` of the job in its detail. A job that waits longer than `heavyQueue.slowWaitMinutes` of the config (10 minutes by default) also says so on the console. The field `ahead` of `heavy-queued` counts only the jobs of the same group, and so does the list of running jobs in the slow line.
- Only the heavy command waits. The checks that read git run while another slot runs its preflight.

### Stop

- A stop now drops each job that waits. The dropped command fails with the text `heavy-queue: dropped (stop)`.
- A drain keeps the gate job that waits. The run still has its result to gate and push. A drain drops only the prepare jobs of a run that it aborts.
- A job that already runs keeps today's rule. A running gate command runs to its end. Then the gates stop with the cause `stopped-by-a-person`, and the run ends as `stopped`.

## Gate order

- The cheap gates run first. The first gate that fails ends the run, so a failed cheap gate never starts the preflight.
- RED order: `clean-tree`, `has-commits`, `remote-moved`, `red-scope`, `clean-room`, `vocabulary`, `preflight`, `red-lint-types`.
- GREEN order: `clean-tree`, `has-commits`, `remote-moved`, `clean-room`, `vocabulary`, `preflight`.
- `red-lint-types` runs after the preflight because the build cache is warm by then.
- The worker gets the text `The gate <name> failed: <why>` for each failed gate.
- There is no separate `changed-lint` gate. The repository group of the preflight runs `changed-lint` once in a round, as one task of its `nx run-many` call. The exit code of the group is the answer. A group that exits with 0 passes only when `.nx/preflight-logs/repository.log` holds the line of a passed task, `✔  nx run tools:changed-lint`. When that line is missing, the gate fails with `changed-lint did not run in the repository group`.
- When the repository group fails, the runner reads `.nx/preflight-logs/repository.log`. It strips the colors. It finds a failed changed-lint task in a line `✖ nx run tools:changed-lint` or `- tools:changed-lint`, or a count `changed-lint: <n> files, <m> findings` with `m` not 0. Then the follow-up is `The gate preflight failed: changed-lint did not report 0 findings`, with the preflight log and the repository log. A passed task, `changed-lint: 0 files` and another failed task give `the group repository failed`. When changed-lint failed with the text `nothing was linted` in its log or in its full log (the setup failed), the follow-up is `changed-lint could not run`. When changed-lint and other tasks failed, the follow-up is `changed-lint and <n> other tasks failed`. The follow-up then names the full log of the changed-lint task.
- Why one run. In the 24 hours of runs of 2026-12-19 to 2026-12-21, 9 work orders got `changed-lint did not report 0 findings` from the preflight gate, 7 of them while the separate gate did not exist and 2 while it did. In all 9 runs the preflight and any separate run used the same command, `nx run tools:changed-lint` with `--base origin/main`, so the base was never the cause. There were three causes. Nx hides the output of a passed task, so the repository log held no count, and the older gate read that as a failure (7 orders). A diff with no file to lint prints `changed-lint: 0 files`, and the parser wanted a line with `findings` (2 orders, issue 3594). The earlier fix ran changed-lint a second time, so the check cost twice and could answer twice.
- Why not a copy of the preflight config without `changed-lint`. The preflight has no flag or env to skip a target. A gate that writes a copy of `tools/config/preflight/preflight.json` must name that path and the path of the preflight entry, and the lint rule `no-repo-paths` forbids both in `ze-factory/domain/gates`. A config key for them needs a change in `domain/director`. So the gate does not skip the task, and it drops the separate run.

## The pass cache

- The runner keeps a pass of a gate that passed. The same commit then does not run the gate again after a failed round of another gate.
- Three gates are cached: `vocabulary`, `preflight` and `red-lint-types`. They read only the commit and `origin/main`.
- Five gates never are: `clean-tree`, `has-commits` and `remote-moved` read the remote and take milliseconds. `red-scope` reads the tracker. `clean-room` reads `ai-plans/upstream` of the main clone, which is outside the commit.
- A pass has this key: the gate, the config, the head, the sha of `origin/main`, a hash of `node_modules/.modules.yaml` of the worktree and the runner fingerprint. The config is a hash of the command. For the preflight it also holds the state and `expectedRedFailures`. A pass of the preflight covers changed-lint, because the repository group runs it. A pass is reused only when the whole key is equal.
- The runner fingerprint holds the Node version, the pnpm version and the tree sha of each path of `selfPaths` at the start commit of the runner. The director reads the two versions once, when the first gate needs the fingerprint. It is undefined, and the cache is off, when the start commit is empty, the main clone was not clean at the start, or a version cannot be read.
- The hash of `node_modules/.modules.yaml` is read at gate time. It changes when an install changes the installed packages. A worktree without that file runs its gates with no cache.
- The runner saves a pass only when the gate passed, the tree is clean, the head did not change while the gate ran and no person stopped the run. It never saves a failed result.
- A reused pass skips the gate. The runner logs the event `gate-pass-reused`. The trace of the run gets the line `<gate>: passed earlier at <time>`.
- The passes live only in the memory of the director process. One store is made when the director starts, and all slots share it. At most 300 entries stay, and an entry older than 14 days is dropped when a pass is saved.
- No file holds a pass, and the director reads no file for a pass. Why: a pass holds no secret. A worker whose harness has no sandbox can write any file of the runner home, so a copied entry with the head of the worker would skip the preflight. Memory of the director is out of the reach of a worker.
- A restart of the director starts with an empty cache. The first gates after a restart run in full.
