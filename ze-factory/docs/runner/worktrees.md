# Runner: worktrees

Package: `ze-factory/domain/worktrees`. It does the worktree of a run, the scratch worktree, the prepare steps and the stand on the base.

## The worktree of a run

- When a run makes a worktree, the runner marks it at once with the run id: `vcs:mark-worktree-run`. The mark lives in the admin folder of the worktree, not in the tree, so a branch never holds it.
- A worktree belongs to the run whose id `vcs:read-worktree-run` prints. A run removes, commits in or pushes from only its own worktree.
- A run that continues a paused claim of its slot reads the mark of the old worktree. The old worktree is a path from `vcs:list-worktrees` whose folder name is `<state>-<n>` or `<state>-<n>-<k>`, with the number of the issue. When it prints the run id of the paused run, and no process works in the worktree (`vcs:list-worktree-processes`), mark it with the new run id and continue in it. Otherwise make a new worktree with the suffix `-2`.
- An old worktree with no mark was made before the marks. Continue in it only when all three are true: the trace note of the paused run names its path, its HEAD is the commit that the checkpoint or the trace names, and no process works in it. Then mark it. Otherwise make a new worktree with the suffix `-2`.
- A worktree with a process that the run did not start is not removed, also when the outcome removes it. A daemon of the build tool is no process of a run. A process is the run's only when its command is one that the run started, for example a gate of the run. End such a process, then list the processes again (`vcs:read-process-start` gives the start of each). Remove the worktree only when the list shows no process, or only a daemon of the build tool. Name the worktree and the process in the trace note.
- A dirty worktree is never removed by the finish. It stays for recovery. The one exception is a scratch worktree of the run that is detached and listed: see "A scratch worktree with changes".
- The finish checks every worktree of the run before it removes it, in every mode that removes: the own worktree and each scratch worktree. It keeps the worktree, and the trace names the reason, when one of these is true: the mark is missing, cannot be read or names another run; a process works in it; the list of processes cannot be read; `git status` lists a file or cannot be read; an ignored file is not build output (the list is in "What a leftover holds") or the ignored files cannot be listed. The own worktree is also kept for unpushed commits in the modes of "The end of a run". A scratch worktree is kept for unpushed commits in every mode.
- The finish removes a worktree with the plain `git worktree remove`. It uses force only for a scratch worktree after its changes are saved as a patch: see "A scratch worktree with changes". When a check cannot be made, the worktree stays.

## The flow of a worktree

1. The runner makes the worktree with `vcs:add-worktree`, from the main clone (`vcs:main-clone-root`). RED creates the branch through the claim first, and later stages check it out.
2. The runner sets up the worktree: first what this repository needs there (`ai-sdlc/repository/knowledge/checks.md`), then `build:install`, `build:build-lint-plugin` (lint hosts load the built plugin), `build:sync-website` (the website lint in the pre-push hook needs the generated `.astro` folder) and `build:install-hooks`. It marks the worktree with the run id (`vcs:mark-worktree-run`).
3. The runner removes the worktree when the outcome of the run removes it (`vcs:remove-worktree`): the section "The worktree of a run" above.

## A worktree that an earlier run left

Live runs showed a gap. A run that ended as `failed` kept its worktree with the commits of the worker in it. The next run of the item did not use it. It made a new worktree with the suffix `-2` and the model started the work again. The runner now resumes in such a worktree, or removes it when it holds nothing.

### Who owns a worktree

- A worktree is owned by this runner only when its mark proves it. The mark is the file `run-id` in the admin folder of the worktree (`vcs:mark-worktree-run`). The runner writes it when it makes the worktree. It has two lines: the run id, then the id of the runner instance.
- The run id must be one of this runner: it starts with `<login>/<machine>/` of the running director and ends with a run stamp. A run id looks like `octo/mbp/mbp-worker-1@20261218T100000Z`.
- The login and the machine are shared by every runner of that user on that machine. Two runners with different homes (`AGENT_DIRECTOR_HOME`) can run at the same time. So the instance id decides. The runner derives it from the absolute path of its home: 16 hex digits of a hash of that path (`instanceIDOf` in `ze-factory/contracts/model/src/model.ts`). It is the same at each start of the same home, and it differs for another home. The runner hashes the path as it is when the path is absolute. It makes a relative path absolute against the working folder first, so two runners in two folders never share an id (`instanceHomeOf` in `ze-factory/domain/director/src/wiring-leftovers.ts`).
- The runner owns a worktree only when the second line of the mark is its own instance id. A mark in the old format has one line and no instance id. Such a worktree is not owned. It stays for a person.
- The instance id is not enough. The runner must also know that the run of the mark is over. The run must hold no slot of the director state. The run folder must hold the file `run-ended.json` (the first line is the run id). The finish of the run writes it just before it frees the slot. A stop writes it too for each run that is released and that the stop frees without a finish. Recovery writes it when it drops a run whose record names a worktree, and keeps the run folder then. A run that recovery drops with no worktree on record never made a worktree, so its folder is removed. A run with a slot in the state is live. A run with no ended file is unknown, and so is every run when the state cannot be read. A live or unknown run keeps its worktree out of both the reuse and the removal. This protects a review worktree, which is always empty, and a worktree of a runner that works at the same time.
- No mark, the mark of another login or machine, another instance, a text that is no run id: the worktree is not owned. The runner never reuses it and never removes it. Look-alike names such as `green-1158-2`, `red-3059-5` and `red-882-w14` made by other people or tools stay as they are.
- The name must be `<state>-<n>` or `<state>-<n>-<k>` for the item, directly under the `.worktrees/` folder of the main clone. A path outside that folder, and a worktree in the `scratch` folder, is not a leftover.
- A process that works in the worktree, other than a daemon of the build tool, keeps the worktree out of both the reuse and the removal.
- The runner finds the processes of a worktree with `lsof -d cwd`. The first column of `lsof` is the program name, so an nx daemon shows there as `node`. The runner therefore reads the full command line of each process that `lsof` lists (`ps -o args= -p <pid>`). A process is the build daemon of the worktree only when that command line starts with the program `node` (a bare name or a path that ends in `/node`), then only option words that start with `-`, then the nx daemon server script (`nx/dist/src/daemon/server/start.js`) under the `node_modules` folder of this same worktree, then the end or a space. An editor, a pager, `tail` or `sed` that names the script as an argument is no daemon. A process that `ps` no longer knows is gone. A process whose command line `ps` cannot read counts as busy. `lsof` exits with 1 when it finds nothing. An exit 1 with no output and no error text means no process. An exit 1 with output keeps those lines. Any other exit code, an exit 1 with an error text and no output, a start failure and a timeout are a failure. The list is then unknown, and the runner never reads it as no process.
- The runner never signals a process by a pid that it read from a file. Nx keeps the pid of its daemon in `.nx/workspace-data/d/server-process.json`, and after a restart that pid can belong to any other process. So the prune of a leftover does not stop a daemon and does not run `nx daemon --stop`. A daemon of a removed worktree stops by itself. The finish of a run is the only place that stops a daemon. It signals (`kill -TERM`) only a pid that it has just seen in the process list of the worktree, with a command line that is the build daemon of that worktree. Right before each signal it reads the command line of the pid again with `ps -o args= -p <pid>`. It signals only when that fresh line is still the build daemon of the same worktree. A pid that `ps` no longer knows, or that now runs another program, gets no signal.

### What a leftover holds

The runner reads these facts of a leftover with git: the head, the status, the commits that `origin/main` does not hold, and the commits that the remote branch `issue-<n>` does and does not hold. It never reads them by guess.

- It holds work when the tree is dirty, or when it has commits that are on neither `origin/main` nor the remote branch.
- It holds work when it has ignored files that are not build output. `git worktree remove` without force deletes ignored files, and `git status --porcelain` does not list them. So the runner also reads `git status --porcelain --ignored`. This is build and cache output and counts as no work: the folders `node_modules`, `.nx`, `dist`, `out-tsc`, `coverage`, `.rslib` and `.astro` at any depth, the generated `.husky/_` at the root of the worktree, and any file that ends in `.tsbuildinfo`. The folders are the constant `BUILD_FOLDERS` in `ze-factory/domain/worktrees/src/ignored.ts`. Any other ignored path makes the leftover hold work. Examples are `tmp/`, `notes/`, a `.husky` file that is not under `.husky/_`, and a `*.log` file. The leftover is kept, and the input file names these files.
- It holds nothing when the tree is clean, it has no ignored file outside the build folders, and its head is an ancestor of the remote branch or of `origin/main`.
- A git error while the runner reads these facts changes nothing. The runner treats the worktree as one that it does not use. The new worktree gets the next free suffix, as before. The runner never removes a worktree that it could not read.

### What the runner does

- It prepares a worktree for item N in state S. Review states never resume a leftover. The runner looks at the owned leftovers of the same item and state.
- A leftover that holds work is reused. When more than one holds work, the one of the newest run is reused and the others stay.
  - The runner marks it with the new run id and sets it up again (the prepare steps).
  - It catches up with `origin/main` by `vcs:fast-forward` with the ff-only rule. It never rebases and never resets.
  - When the leftover has no commit of its own and the remote branch exists, it first fast-forwards to the remote branch.
  - The work order tells the worker that the worktree holds work of an earlier run. The input file `inputs/resumed-worktree.md` holds the path, the earlier run id, the head sha, the commits of `git log origin/main..HEAD --oneline`, the lines of `git status --short` and the ignored files that are not build output. The worker continues and does not start again.
  - The runner builds the input file and the trace note after the fast-forward and the catch-up. They give the head and the commits as the worker finds them.
- A leftover whose branch diverged from the remote branch is reused too. It holds the work. The runner does not merge. The input file says how many commits the remote branch holds that the worktree lacks, and tells the worker to merge the remote branch itself. The worker never rebases and never resets.
- A leftover that holds nothing is removed with the plain `git worktree remove` of the git port, never with force. The runner inspects the leftover again inside the lock, right before the remove. Up to 60 seconds can pass between the first inspection and the lock. The runner reads the owner and the idleness of a leftover once before the lock, and again inside the lock. The runner removes the worktree only when it is still empty, owned and idle. When git refuses the removal, the worktree stays. The fresh worktree then takes the base name `<state>-<n>`, or the freed suffix. The suffix does not grow.
- The runner logs one event `leftover-worktree-removed` for each removal, with the path, the name and the reason.

### The end of a run

- Every mode that removes also keeps the worktree for the checks of "The worktree of a run": the mark, the processes, the changed files and the ignored work files. A blocked run that wrote an ignored note, for example `ai-plans/blocker-notes.md`, keeps its worktree.
- `failed`: keep the worktree when it holds uncommitted edits, ignored work files or commits that are not pushed, or when the runner cannot inspect it. Remove it when it holds none. A stop by a person (a drain or a stop now) keeps the worktree.
- `blocked`: remove the worktree when it is clean and all its commits are pushed. Keep it otherwise.
- `completed` and `handed-off`: remove the worktree when it is clean.
- `paused` and `needs-input`: keep the worktree.
- Before any of these checks, the finish ends the harness of the run by its exit keys (`endSession` in `ze-factory/domain/sessions/src/session-end.ts`). A harness that does not end keeps the worktree whole, with no check and no removal, and the slot goes to `needs-person`.

### The start of the runner

- When the runner starts and has recovered its runs, it prunes the owned leftovers that hold nothing. It looks at every state and every item, with the rules of "Who owns a worktree".
- It skips each worktree that a run in the state of the director names. The rules of ownership above already keep out a worktree of a live run.
- It logs one event `leftover-worktree-removed` for each removal. A git error for one worktree leaves that worktree alone and the prune goes on.
- The code is in `ze-factory/domain/worktrees/src/leftover.ts` (the rules) and `ze-factory/domain/director/src/wiring-leftovers.ts` (the start). The code of the process check is in `ze-factory/domain/worktrees/src/daemon.ts`, and the code of the run standing is in `ze-factory/domain/worktrees/src/standing.ts`. The spec cases are ADWT-50 to ADWT-67, ADWT-80 to ADWT-102, ADWO-70 to ADWO-73, ADLS-01 to ADLS-05, ADG-07 to ADG-10d, ADM-06 and ADM-07, and FIN-09B to FIN-09D and FIN-33 to FIN-41, ADST-43, ADRC-24, ADLI-01 to ADLI-03, ADIR-19 to ADIR-19B, ADLS-07 to ADLS-09, ADSS-01 to ADSS-09, ADSP-01 to ADSP-12, ADPS-01 to ADPS-05, ADSG-01 to ADSG-06, FIN-70 to FIN-79, FIN-80 to FIN-83, ADG-28 to ADG-35, ADPL-17 to ADPL-21, ADRU-21 to ADRU-27, ADWT-68 and AD-CLI-14C.

## The choice of the worktree

- The name of the worktree of a claim is `<state of the claim>-<n>`, for example `red-review-<issue>`, also when a worktree of an earlier state of the issue exists. When the name is taken, add `-2`, then `-3`.
- The worktree is under the `.worktrees/` folder of the main clone. There is no second clone, no copy of the repository and no worktree outside the main clone.
- A branch `issue-<n>` exists only on the remote: the runner makes the worktree on it with `vcs:add-worktree`.
- Before the runner makes the worktree, it compares a local branch `issue-<n>` with the remote branch `issue-<n>`, with `vcs:count-own-commits`. The upstream that the local branch tracks does not matter.
- No branch `issue-<n>` exists, local or on the remote: the runner creates it from main with `vcs:add-worktree-new-branch`.
- A local branch `issue-<n>` holds commits that are not on the remote: another session made them. The runner does not use or delete that branch. It makes a detached worktree on the remote branch with `vcs:add-worktree-detached` and pushes with `vcs:push-detached`.
- A local branch `issue-<n>` holds commits that are not on main, and no remote branch `issue-<n>` exists: a run without a claim left them. The runner does not use, push or delete that branch. It makes a detached worktree on `origin/main` and pushes with `vcs:push-detached`. The trace note names the left branch and its commit.
- A local branch `issue-<n>` is checked out in another worktree: the runner does not use or remove that worktree. It makes a detached worktree on the remote branch and pushes with `vcs:push-detached`.
- A local branch `issue-<n>` is behind the remote one and holds no commit of its own: the runner makes the worktree on it, then fast-forwards it with `vcs:fast-forward`.
- A branch `issue-<n>` that holds no commit of its own and sits on an older main: the runner fast-forwards it to main with `vcs:fast-forward`, with the branch `main`.
- A worktree for the item already exists under `.worktrees/`: the runner uses it only as the section "The worktree of a run" above and the section "A worktree that an earlier run left" say. Otherwise it keeps its uncommitted edits and makes a new worktree with the suffix `-2`, from the remote branch.
- A folder under `.worktrees/` that `vcs:list-worktrees` does not show is not a worktree. The runner does not use it and does not remove it. It uses the name with the suffix `-2`.

## No worktree and scratch worktrees

- A plan, a plan review, a decision and a merge start with no worktree (`NO_WORKTREE_STATES` in `ze-factory/domain/worktrees/src/worktree-plan.ts`). A step that only posts comments or changes labels needs none.
- A scratch worktree is detached. Its name is `<state>-<n>-scratch`, in the folder `scratch/<run id>` of the folder `.worktrees`. Its base is `origin/main`, `origin/issue-<n>`, or `origin/issue-<n>` with `vcs:merge-main-no-commit`. The runner makes it when a result asks for it. In plan and plan review it also makes one at `origin/main` before the order. It marks each one with the run id and sets it up as in step 2.
- The runner never gives the worktree of a slot as a scratch worktree. A new scratch worktree costs about 10 minutes of install and build.
- Before the removal of a scratch worktree, a worker may stop the daemon of the build tool in it (`build:stop-daemon`): a daemon of a removed worktree keeps a stale project graph. The runner itself signals a daemon only as the section "Who owns a worktree" says. It removes the scratch worktree with `vcs:remove-scratch-worktree`.
- A command that needs a token gets it through the environment (`tracker:export-token`), never on the command line. A worker session gets no token.

## The prepare steps

The runner runs these steps in this order in each new worktree and scratch worktree: `install`, `build-lint-plugin`, `build-core`, `sync-website`, `install-hooks` (the actions of the build tool setup). The text that each action had in the setup file for a worker follows.

- `install`: Run it in the root of the worktree that will run the next command, for example the pick worktree, never in the root of the main clone. Check the current folder first.
- `stop-daemon`: Run it in the root of the worktree whose daemon you stop.
- `install-hooks`: Then `.husky/_/pre-push` must exist in the worktree. Without that folder, a push runs no pre-push hook and prints nothing.
- `build-lint-plugin`: A new worktree needs it before the lint tests, the pre-commit hook and the clean-room tool; without it they fail on a missing `dist`.
- `build-core`: A new worktree needs it before a spec that imports `@better-effect/core`, for example the vocabulary spec. `build-lint-plugin` does not build core. Without it, the first case fails on a missing module.
- `sync-website`: Run it once in a new worktree. Without it, the website lint fails in the pre-push hook. A branch that is older than the website has no project `website`. When the build tool answers `Cannot find project 'website'` in each of the three attempts, the runner skips this step, and the log of the step says so.

Each prepare command and each build command of a plan measure is a heavy job, and each attempt of it is a job of its own. A job waits its turn in the heavy queue (`ze-factory/domain/heavy-queue`) before it runs, so that a few runs do not install and build at the same time. The gates use the same queue (`ze-factory/docs/runner/gates.md`, "The heavy queue"). A slot has one job at a time. When the run is aborted, a prepare job that waits is dropped.

When the last attempt of a step prints `Failed to process the project graph` or `Unable to create nodes`, or prints a line that starts with `NX ` and holds `Cannot find project '`, the step gets one more attempt. The text `Cannot find project '` of another tool does not count. The runner never runs `nx reset`, because the cache folder is shared by all worktrees. The build tool could not read its project graph. The extra attempt goes to the back of the heavy queue, and that wait is the pause. The prepare log names it `=== <key> attempt 3 (nx graph)`. A step that fails with another text gets no extra attempt. A stop by a person ends the extra attempt like any other.

## The branch of an issue

- The first claim of the tests is the ref `claim/red-<n>` too. Make the branch `issue-<n>` after that claim. The branch is not a claim.

## Version control actions of the runner for a worktree

- The worktree actions take the path `.worktrees/<name>` relative to the current folder. Run them from the root of the main clone. Run from inside a linked worktree, they make a worktree nested in it.
- Run each `add-worktree` action from the root of the main clone (`vcs:main-clone-root`). The path `.worktrees/<name>` is relative: from inside `.worktrees/` it makes `.worktrees/.worktrees/<name>`, and the build tool then sees each project twice and cannot read its project graph.
- `add-worktree`: `git worktree add .worktrees/<name> <branch>`
- `add-worktree-new-branch`: `git worktree add -b <branch> .worktrees/<name> origin/main`
- `count-own-commits`: `git rev-list --count <base>..issue-<n>` The base is `origin/issue-<n>` when the remote branch exists, else `origin/main`. It prints how many commits the local branch holds that the base does not. 0: no commit of its own.
- `remove-worktree`: `git worktree remove <path>` Run it, and each command after it, from the main clone. A shell whose current folder is the removed worktree cannot start the next command.
- `remove-scratch-worktree`: `git worktree remove --force <path>` Use it only for a scratch worktree that this run made and that holds only throwaway edits of a measurement. The plain form refuses a worktree with uncommitted edits. Never use it on a worktree of another run.
- `mark-worktree-run`: `printf '%s\n' "<run id>" > "$(git -C <worktree path> rev-parse --git-path run-id)"` It writes the run id into the admin folder of the worktree, outside the tree. The inner command prints an absolute path for a linked worktree. Use it as it is: do not put the worktree path in front of it.
- `read-worktree-run`: `cat "$(git -C <worktree path> rev-parse --git-path run-id)" 2>/dev/null` It prints the run id of the run that owns the worktree. No output: no run marked it.
- `scratchpad-dir`: `d="$(git rev-parse --path-format=absolute --git-common-dir)/ai-sdlc-scratchpad/<run id>" && mkdir -p "$d" && printf '%s\n' "$d"` It prints the run folder of a run. The runner makes it. The folder is in the admin folder of the main clone, outside each tree, and the same path works from a linked worktree. In a linked worktree `.git` is a file, not a folder.
- `list-worktrees`: `git worktree list --porcelain` Each `worktree <path>` line is a registered worktree.
- `list-worktree-processes`: `lsof -d cwd 2>/dev/null | grep -F "<worktree path>"` It prints one line for each process whose working folder is in the worktree: the command, then the process id. No output: no process works there.
- `read-process-start`: `TZ=UTC ps -o pid=,lstart=,command= -p <process id>` It prints the start time of the process in UTC, then its command. A plain `ps` prints the local time of the machine, and a worker converted it by hand.

The prepare builds `lint` and `core`. The build of `lint` builds `kernel` too, so the `dist` of `kernel`, `lint` and `core` exists after the prepare. That is all that the repository group of the preflight and `nx run tools-check-boundaries:run` need: a fresh worktree passes the boundaries check after these steps. The failure `ERR_MODULE_NOT_FOUND` for `kernel/dist/index.js` that gates showed was not a missing build. The preflight (`packages/tools/preflight`) used to run its groups (`tools/config/preflight/preflight.json`) in parallel in one worktree. A task that the build tool takes from its cache first deletes the output folder and copies it back. For a few milliseconds the `dist` of `kernel` was missing, and a group that imported it failed. A new prepare step cannot prevent that. The preflight now runs its groups one after the other, in the order of the config (`runInOrder` in `packages/tools/preflight/src/preflight-model.ts`). A second group starts only after the first group ended, a failed group does not stop the next one, and the report format is the same. The cost is the sum of the run times of all groups except the longest one, because the longest group would run alone in any case. With the two groups of the config this is the run time of the shorter group, about 12 seconds.

## The scratch worktrees of an order

- The scratch worktrees: the runner makes each scratch worktree in the folder `scratch/<run id>` of the folder `.worktrees` of the main clone (a folder inside the data folder of version control breaks the declaration build of a package), and writes one line for it into the file `scratch-worktrees.jsonl` of the run folder: its path, its base and the files of a merge conflict. It makes a new scratch worktree for each base that you ask for, and removes all of them at the end of the run. Use one only for a measurement.
- A request for a base that the run listed already answers with the listed folder, when `git status` shows no change in it. That costs no new add and no new prepare. When the folder holds a change, the runner makes a new one with the next suffix.
- A red review order gets the scratch worktree of the issue branch before the order is written (`upfrontInputs` in `ze-factory/domain/work-order/src/upfront-scratch.ts`). The reviewers of 24 red review orders in 24 hours asked for it in 5, and each ask cost one extra round. Plan reviews (71) and code reviews (4) never asked for it, so they do not get it. The harness of a red review starts in its own detached worktree as before. The scratch worktree is a second folder, and the input file `inputs/scratch-worktree.md` names its path. When the issue has no branch on the remote, or the prepare fails, the order has no such file and the worker may still ask. A stop during the prepare ends the order as stopped.

## A scratch worktree with changes

A scratch worktree often holds a file that a measurement wrote. Without a rule these worktrees pile up: 41 were registered at one time. The runner now saves such changes as a patch and removes the worktree.

- When: at the end of an order, and at the start of the runner for the scratch worktrees of earlier runs.
- The worktree must pass all of these checks. It is detached, so it is on no branch. The run that made it listed it in `scratch-worktrees.jsonl`, or, at the start, its mark names an ended run of this login, this machine and this runner. Its path is in the scratch root of the run, in the folder `.worktrees`, or in the old folder `scratch-worktrees` of a run folder. No process works in it. It holds no ignored file that is not build output. It holds no commit that is not pushed. No rebase, merge, am, cherry-pick, revert or bisect is in progress in it: during such an operation `HEAD` has moved and the real commits hang only on the admin folder of the worktree, so the runner keeps the worktree whole (`operationIn`). The check runs for a clean scratch worktree and for the leftover worktrees of issues too. The name is not `room`, and it is not the worktree of the run. The unpushed check compares with the remote branch of the order, which is the branch of the worktree record of the run, or `issue-<n>` when the run has none.
- A clean scratch worktree is removed with the plain `git worktree remove`.
- When it holds changes, the runner makes these checks one after the other. Any doubt keeps the worktree whole.
  - The git folder of the worktree is the one that the main clone lists for it: the `gitdir` file of one folder under `<common dir>/worktrees` names `<worktree>/.git`, and `git rev-parse --absolute-git-dir` in the worktree gives that same folder. A model can write the `.git` file of the root, so every git call that reads the state of the worktree runs with `--git-dir` and `--work-tree` pinned to that trusted folder. A forged `.git` file keeps the worktree.
  - No file is marked assume-unchanged or skip-worktree: `git ls-files -v` of the real index shows no lowercase flag and no `S`. Git does not see an edit in such a file, so a patch would lose it.
  - The runner stages all files into a copy of the index (`GIT_INDEX_FILE` names a temp file outside the work tree), with `git add -A`, hooks and the file system monitor off. The real index of the worktree never changes, so a kept worktree is not left staged.
  - The raw diff of the copy (`git diff --cached --raw -z --no-abbrev --ignore-submodules=none HEAD`) has no entry of mode `160000`, and `git ls-files -s` of the copy lists no entry of mode `160000`. A nested repository, an embedded worktree and a submodule are staged only as a gitlink, and the forced removal would delete them with all their work. A config `diff.ignoreSubmodules=all` or `ignore=all` in `.gitmodules` does not hide them, and an initialized submodule keeps the worktree even when only a file inside it changed.
  - No path named `.git` exists below the root of the worktree. Git never stages a nested `.git` that is no valid repository, and the forced removal would delete it.
  - The real index holds no staged version that the files do not hold. For each path that the real index changes against `HEAD`, the copy must hold the same blob and mode, except for a staged deletion. An unmerged path keeps the worktree.
  - For each changed regular file, `git hash-object --no-filters` of the bytes on disk equals the staged blob. A `.gitattributes` rule (`text=auto`, `eol`, a clean filter) can change the bytes at staging, and the patch would not give the original bytes back. A path with a line break cannot be checked, so it keeps the worktree.
- Then the runner lets git write the patch itself, `git diff --cached --binary HEAD --output=<file>` on the copy, so the patch never passes through a string and bytes that are no UTF-8 survive. The adapter creates a fresh file `<patch>.tmp-<random>` with the exclusive flag, lets git write into it, and renames it to `<patch>`. It refuses when `<patch>` exists, even as a link (`lstat`), so a link that a model planted at the predictable path is never written through.
- Then the check proves that the file is whole: the runner reverse-applies the patch (`git apply --reverse --cached <file>`) into a second copy of the staged index, and `git write-tree` of that copy must equal `HEAD^{tree}`. A file cut off inside a file or exactly at the border of a file leaves a path unreverted, so the tree differs and the worktree stays. Only after that check, and after the file is read back and is not empty, does the runner drop the temp indexes and remove the worktree with `git worktree remove --force` under the git lock. This is the only place where the runner uses force. It never runs `git reset --hard` or `git clean`. Ignored build folders stay out of the patch.
- Any doubt keeps the worktree and the log says why: it is not listed, it is on a branch, a process works in it, it holds an ignored work file or an unpushed commit, its git folder is not the trusted one, a file hides an edit, the patch cannot be written, the path of the patch exists, the patch does not pass the reverse apply, is not read back or is empty, a nested repository, embedded worktree, submodule or `.git` path is there, a staged-only version or a filtered byte is there, an operation is in progress (`MERGE_HEAD`, `REBASE_HEAD`, `CHERRY_PICK_HEAD`, `REVERT_HEAD`, `BISECT_LOG`, `BISECT_START`, `rebase-merge`, `rebase-apply`, `sequencer`), or a git step fails. The runner never removes a branch worktree, the room of a slot or a branch.
- A patch file that exists already keeps the worktree, because the runner never replaces it. After a failed earlier try, a person removes the old `scratch-<name>.patch` and its `.base` file, or reads them: they hold the work of that try.
- Where the patch is: in the run folder of the run that made the scratch worktree (`<git common dir>/<scratch folder>/<run id>/scratch-<name>.patch`, where the run id is the text `<login>/<machine>/<agent>@<time>`). When that folder is gone, the patch is in the scratch root of the run: `.worktrees/scratch/<run id>/scratch-<name>.patch`, with each `/` of the run id written as `-`.
- The base: the patch applies to the `HEAD` sha that the scratch worktree had. The runner writes that sha into the side file `<patch>.base` (next to the patch, one line) and into the event `scratch-patch-saved` (the field `base`). The patch itself has no extra text, so that `git apply` takes it as it is.
- How a person uses a patch: read the base sha in `<patch>.base`, go to a clean worktree at that commit (`git worktree add --detach <path> <base>`), then run `git apply <path of the patch>`. New files and binary files come back too. Check with `git status`, then commit what you want.
- The log events are `scratch-patch-saved` (the path of the worktree, of the patch and the base sha), `scratch-kept` (the path and the reason) and, at the start, `leftover-worktree-removed` for each removal.
- Old scratch worktrees whose mark has no instance file, or whose mark is of an older form, have no proof of their owner. The runner leaves them. Remove them by hand after you check them.
- The code is `saveThenRemoveScratch` in `ze-factory/domain/worktrees/src/scratch-save.ts`, `pruneScratches` in `ze-factory/domain/worktrees/src/scratch-prune.ts`, the end of an order in `ze-factory/domain/director/src/finish-worktree.ts`, and the start in `ze-factory/domain/director/src/wiring-leftovers.ts` with the saver in `ze-factory/domain/director/src/wiring-scratch-patch.ts`. The checks are in `ze-factory/domain/worktrees/src/scratch-keep.ts` and `scratch-raw.ts`. The git calls are `adminDir`, `stageCopy`, `diffCachedRaw`, `indexEntries`, `indexTags`, `hashFiles`, `nestedGitPaths`, `writePatch`, `checkPatchApplied` and `dropStage` in `ze-factory/contracts/ports/src/git.ts`, with the adapter in `ze-factory/adapters/git/src/git-stage.ts` and `git-admin.ts`.

## The room of an order with no worktree

- A plan, a plan review, a decision, a merge and a job order have no worktree, but the harness needs a folder to start in. The runner gives it a room: a detached worktree at `origin/main` in the folder `room` of the scratch root of the run (`roomPathOf` in `ze-factory/domain/worktrees/src/room.ts`).
- The room has `AGENTS.md`, `CLAUDE.md` and `ai-sdlc/` at its root. A job order gets a bare room that the runner does not install or build in. A worker order gets the room of its slot, see "The room of a slot".
- The runner marks the room with the run id and its own instance id, as it marks any worktree. `makeRoom` adds the room under the git lock and writes the mark.
- `makeRoom` reuses a room that already exists only when both marks are this run and this runner instance. A room whose mark is missing, unreadable or foreign makes `makeRoom` fail. The runner never uses such a folder.
- A failed add, a failed mark write or an unreadable list of worktrees also makes `makeRoom` fail. It names the stderr of git. When the add worked and the mark write failed, `makeRoom` removes that fresh room again in the same step with a plain `git worktree remove`, because the room is empty and this call made it. When that remove fails too, the failure text names both faults.
- `removeRoom` uses the plain `git worktree remove`. It never forces the remove, and it never resets, cleans or deletes a branch.
- `removeRoom` removes the room only when all of these are true: the mark names this run, the instance names this runner, no process works in the room (the same process list as the finish; a list that cannot be read keeps the room), `git status` is clean, no ignored path is work (build output is no work, as in "Who owns a worktree"), and the room holds no commit that `origin/main` lacks.
- A check that cannot be made keeps the room. `removeRoom` returns the reason, and the runner names it in the trace.
- The finish ends the harness process before it runs these checks. A process that stays in the room is a reason to keep it, as for any worktree.
- The start prune also looks at leftover rooms (`pruneRooms` in `ze-factory/domain/worktrees/src/room-prune.ts`). A room is a worktree whose path is `<worktrees folder>/scratch/<run>/room`. The prune removes it under the same rules as any leftover: the mark is a run of this machine and login, the instance is this runner, the run has ended, no process works in it, it is clean, it holds no ignored work and no commit of its own. The log has `leftover-worktree-removed` for each removal. A room that fails any rule stays.
- When a job trips (three failed passes in a row), the runner ends the harness and removes the room before it drops the run record. When the harness does not end, or the room is not clean, the room stays and the log has `room-kept` with the reason.
- The director makes the room when it prepares the place of the order (`placeFor` in `ze-factory/domain/director/src/wiring-place.ts`) and logs `room-ready`. A job removes its room after the harness ended. When the harness did not end, the room stays and the log has `room-kept` with the reason.

## The room of a slot

- A worker order with no worktree (plan, plan review, decision, merge) uses the room of its slot: `<worktrees folder>/scratch/slot-<slot>/room` (`slotRoomPathOf` in `ze-factory/domain/worktrees/src/room-reuse.ts`). A job order keeps the room of its run.
- The measurement of a plan or a plan review runs in this room. The room is the one prepared folder of the order: the harness starts in it, and `inputs/measurements.md` names it. Before this rule the measurement made a second worktree at `origin/main` and prepared it for each order, which was most of the 2.4 minutes between the claim and the order of a plan review.
- `acquireRoom` runs at the start of the measurement and again when the director prepares the place. It resolves `origin/main` first. Then it takes the first line that is true:
  - The room has the mark of this run and this runner: use it.
  - The room is detached at the current `origin/main`, carries the instance of this runner, has no process, has no changed path, has no ignored work path, and passes the prepare proof of the next bullet: mark it with the new run and use it. The prepare is skipped. The event `room-ready` has `reused: true`.
  - The room has the same checks except that the prepare proof fails (no marker, another head, a changed module list or a missing built file): use it and prepare it in place. This never fails the order.
  - Otherwise: remove it with `removeRoom` (the plain remove, never forced) and make a new room at the same path. When `removeRoom` keeps the room, the order gets a room of its own run at `roomPathOf`, and the log has `room-kept` with the reason.
- The prepare marker is the file `room-prepared` in the git folder of the room, outside the work tree. It has two lines: the sha of the head at the end of a passed prepare, and the sha256 hash of `node_modules/.modules.yaml` taken right after that prepare. The room is prepared only when all of these are true: the marker sha is the head that the main clone lists for the room (`git worktree list`, never `git rev-parse HEAD` in the room); the hash of the current `node_modules/.modules.yaml` is the stored hash; and each file of the config list `builtFiles` (`ze-factory/config/ze-factory.json`: the `dist` entry files of `kernel`, `core` and `lint`, which the prepare builds) exists in the room. When one fails, the room is prepared again in place.
- The git folder of a room is trusted only through the main clone. The root of the room is writable by the model, so the model can forge the `.git` file there and point it at a fake git folder with a fake marker, a fake instance mark, a clean status and a fake head. The adapter therefore finds the git folder of the room in the main clone: one folder under `<common dir>/worktrees` has a `gitdir` file that names `<room>/.git`, and `git rev-parse --absolute-git-dir` in the room equals that folder. The marker, the run mark and the instance mark are read from that folder, never through the room. `status`, `ignored`, `head` and `operationIn` run with `--git-dir` and `--work-tree` pinned to it. When the check fails, each of these calls fails with a `GitError`. The room then counts as not owned and not clean: it is not reused, `removeRoom` keeps it, and the order gets the room of its own run with a `room-kept` event. The check never fails the order.
- Trust: a room carries its build folders from one order to the next. This is the same trust class as the shared cache of the build tool. A changed file inside `node_modules` or `dist` is NOT detected: the proof checks the head, the module list and that the built files exist, and nothing more. A model could write there, and the next order would use that file. The marker is out of the reach of a model that only writes into the work tree, and a forged `.git` file no longer helps. The residual risk is a model that writes into the git folder of the room itself. With the config `sandboxWorkOrders` on, that folder is not in the writable set of a room order, so the risk is closed. With it off, nothing confines the model, and it could make a marker. The status check catches a changed tracked file, and the ignored-file check catches ignored work files, but neither catches a changed file in a build folder.
- A slot room that holds a change, a process or an ignored work file, or that cannot be removed for another reason, is kept for good, and each order of the slot then gets the room of its own run. The director logs `room-kept` with the path and the reason once for each director run, not for each order. A person can act on it: look at the room, save what it holds, and remove it with `git worktree remove`.
- When the harness of a worker run does not end, the finish keeps the room and the trace names its real path: the room of the slot when it carries the mark of this run, else the room of the run.
- The finish does not remove the room of a slot. The next order of the slot decides when it starts: it compares the room with the `origin/main` of that moment.
- The room of a slot is removed when the run of the director ends (drain, stop or cap): `endAllRetiringRooms` in `ze-factory/domain/director/src/wiring-leftovers.ts` runs after all harnesses ended. It removes each slot room of this runner with `removeRoom` and logs `room-retired`. A room that `removeRoom` keeps stays, and the log has `room-kept`. The start prune removes the rooms that a crashed runner left.
- `room-ready` has the detail `path`, `how` (`made` or `reused`), `reused` (true when the room came from an earlier order) and `prepared`.

## Stray changes in the main clone

The main clone is read only for a worker. The work order says so (rule 9). A worker can still break the rule, for example with a git command that has no `-C <worktree path>`. Then changes appear in the main clone while the worker edits its worktree. The director heals this clone. Code: `loop-heal.ts` in `ze-factory/domain/director/src`, and `main-clone-heal.ts` and `stray-plan.ts` in `ze-factory/domain/worktrees/src`.

The heal is off by default. The runner cannot tell a stray change of a worker from an edit of a person. A person who edits the main clone while the runner runs would lose that edit to the heal. With the heal off, the director only logs `main-clone-dirty` and the runs use the last base.

How to turn it on: set `"healMainClone": true` in `ze-factory/config/ze-factory.json`. The risk is a person's edit in the main clone. The heal saves every change first, so the edit is in the strays folder, but the clone no longer holds it. Do not edit the main clone while the heal is on.

When the heal runs, with `healMainClone` on:

- The director reads the status of the main clone when the loop starts. It heals only when that status was empty. When the clone was dirty at start, or the read failed, it never heals. It logs `main-clone-dirty` as before.
- The heal starts when the base stand of a tick lists changed paths. It runs at most once for each tick, under the same serial lock as the worktree preparation.
- After a failed heal, the director does not try again for the same list of changed paths. It tries again when the list changes.
- The heal refuses at once when the status lists an unmerged entry (`U` on either side, `AA` or `DD`), or when the git folder of the main clone holds `MERGE_HEAD`, `REBASE_HEAD`, `CHERRY_PICK_HEAD`, `REVERT_HEAD`, `rebase-merge` or `rebase-apply`. It saves nothing and restores nothing. The log has `main-clone-heal-failed` with the reason `unmerged: <path>` or `operation-in-progress: <name>`. A git folder that cannot be read refuses the heal too.

What the director saves:

- It makes the folder `<runner home>/main-clone-strays/<UTC time>`, for example `main-clone-strays/20261221T100509042Z`. The time has milliseconds. When that folder exists, the name gets `-1`, `-2` and so on, so two heals never share a folder.
- It writes `staged.patch` (`git diff --cached --binary`) and `working.patch` (`git diff --binary`) of the listed tracked paths into it. Both diffs ignore the git config of the person: they use `--no-ext-diff`, `--no-textconv`, `--no-color`, `--no-renames`, `--src-prefix=a/`, `--dst-prefix=b/` and `--full-index`, and `core.quotePath=false`.
- It writes `status.txt`, with the status letters and the path of each entry.
- It writes `untracked.txt` with the list of untracked files, and copies each file into `untracked/<path>`. A copy keeps the exec bit of its file and stays private to the owner.
- Any save step that fails stops the heal. A tracked path with two empty patches also stops it. A tracked path with no `diff --git a/<path> b/<path>` line in a saved patch stops it too (`no-patch-header: <path>`). Nothing is restored in all these cases.

What the director restores, only after the whole save:

- Just before the restore, it reads both diffs of the listed paths again and compares them with the saved patches, byte for byte. Any difference, or a failed read, stops the heal (`changed-during-heal`, `recheck-failed: <text>`). Nothing is restored and no file is moved.
- It runs `git restore --source=HEAD --staged --worktree -- <paths>` with the tracked paths that the status listed. A staged rename lists two paths, and it restores both. It takes the paths literally, so a name with `*` or a leading `:` is no pattern.
- It moves each untracked file out of the clone. It removes the file only when its copy in the strays folder is the same, byte for byte.
- It reads the status again. An empty status logs `main-clone-healed` with the file count and the folder, and prints one line that names the folder. Any other result logs `main-clone-heal-failed` with the reason.

What the director never does:

- It never runs `git reset --hard`, `git clean`, `git stash` or `git checkout .`.
- It never touches an ignored file, and never touches a path that the status did not list.
- It refuses a path that is absolute, that leaves the clone, that is inside `.git` or that is a folder, for example a nested repository. The heal then fails and changes nothing.

How to apply a saved change again:

1. Go to the folder that the log line names. The line names both patch files.
2. Run `git apply --index staged.patch` in the clone where you want the staged change.
3. Run `git apply working.patch` for the changes that were not staged.
4. Copy the files from `untracked/` back where you want them.
