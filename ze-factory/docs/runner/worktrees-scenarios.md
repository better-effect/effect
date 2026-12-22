# Runner: worktrees, the scenarios

This file lists each scenario of the worktree steps, the code that handles it, the end state and the test that proves it. The rules are in `ze-factory/docs/runner/worktrees.md`. The rules of the git calls are in `ze-factory/docs/runner/git-calls.md`.

Kinds: V is a valid case, I an invalid case, X an exceptional case, S a safety rule. The test ids are in the package `ze-factory/domain/worktrees/test` unless the row names another folder.

The steps: W1 make the worktree of a run. W2 make the room. W3 make a scratch worktree on request. W4 prepare. W5 end the own worktree. W6 end a scratch worktree. W7 clean up at the start. W8 the git calls of all steps.

## W1 The worktree of a run

| Scenario                                          | Kind | Handled by                             | End state                                                                                        | Test id                                               |
| ------------------------------------------------- | ---- | -------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| No branch, local or remote                        | V    | `worktree-plan.ts` row 3               | new branch from `origin/main`, marked                                                            | ADWT-07, ADWT-15                                      |
| Remote branch only                                | V    | row 4                                  | tracking branch, worktree                                                                        | ADWT-08, ADWT-24B                                     |
| Local branch behind the remote, no own commits    | V    | row 8                                  | fast-forward to the remote, then ff-only to main                                                 | ADWT-12                                               |
| Local branch ahead or diverged                    | I    | row 6                                  | detached on `origin/issue-<n>`, with a note                                                      | ADWT-10, ADWT-24D                                     |
| Local commits and no remote branch                | I    | row 7                                  | detached on `origin/main`, with a note                                                           | ADWT-11                                               |
| Branch checked out in another worktree            | I    | row 5                                  | detached, pushed from the detached head                                                          | ADWT-09                                               |
| Catch-up to main is refused or fails              | I    | `worktree.ts` `catchUpOf`              | worktree made, `catchUpRefused` names the base, `behindMain` counts the missing commits          | ADWT-46, ADWT-48, ADWT-24C                            |
| Catch-up to main passes                           | V    | `catchUpOf`                            | `behindMain` is 0, nothing counted                                                               | ADWT-47                                               |
| Resume the worktree of a paused claim             | V    | `worktree.ts` `continuedOf`            | reused and marked again                                                                          | ADWT-05, ADWT-16                                      |
| Paused claim, but a process works in the worktree | I    | `continuedOf`                          | not reused, next suffix                                                                          | ADWT-20                                               |
| Old worktree with no mark                         | V    | `leftover.ts` ownership                | not owned, not reused, a new `-2` worktree (the doc says so)                                     | ADWT-58, ADWT-86                                      |
| Owned leftover with work                          | V    | `leftover.ts`                          | reused, with `resumed-worktree.md`                                                               | ADWT-50, ADWT-51, ADWO-70 in `domain/work-order/test` |
| Owned empty leftover                              | V    | `leftover.ts`                          | removed, the name is free again                                                                  | ADWT-52, ADWT-53, ADWO-71 in `domain/work-order/test` |
| Empty leftover with a rebase or merge in progress | X    | `removeIfStillEmpty`                   | kept, the name stays taken                                                                       | ADWT-100, ADWT-101                                    |
| Look-alike, other owner, other instance           | I    | `leftover.ts` ownership                | untouched                                                                                        | ADWT-58, ADWT-84, ADWO-72 in `domain/work-order/test` |
| Git error while the facts are read                | X    | `work-order.ts`                        | the leftover stays, the cause is `worktree-add-failed`                                           | ADWT-63, ADWO-73 in `domain/work-order/test`          |
| Folder under `.worktrees` that git does not list  | I    | `takenNamesOf`                         | taken, the next suffix is used                                                                   | ADWT-21                                               |
| All names up to `-9` are taken                    | X    | `worktree-plan.ts` `NAME_SUFFIX_LIMIT` | `no-worktree-name`                                                                               | ADWT-19                                               |
| A person deletes the folder of a run              | X    | the finish (`worktrees.md`)            | kept with the reason that the changed files cannot be listed; a person runs `git worktree prune` | doc                                                   |
| A person edits the worktree during the run        | X    | the finish                             | kept                                                                                             | FIN-41 in `domain/director/test/finish.spec.ts`       |
| Review state with no pull head                    | I    | `worktree-plan.ts`                     | refused                                                                                          | ADWT-40                                               |
| Pull head moved between the fetch and the add     | X    | `worktree.ts` `headProblem`            | failed, the record is kept                                                                       | ADWT-42                                               |
| Fetch of the pull head fails                      | X    | `fetchFirst`                           | failed with the git text, no add                                                                 | ADWT-43                                               |
| The add fails                                     | X    | `addWorktree`                          | failed, the git text is in the detail, nothing is removed                                        | ADWT-23                                               |

## W2 The room

| Scenario                                                               | Kind | Handled by                            | End state                                   | Test id                                                     |
| ---------------------------------------------------------------------- | ---- | ------------------------------------- | ------------------------------------------- | ----------------------------------------------------------- |
| Room with the mark of this run                                         | V    | `room.ts`                             | reused                                      | ADRM-03                                                     |
| Missing room                                                           | V    | `room.ts`                             | added detached at `origin/main`, marked     | ADRM-02                                                     |
| Slot room that an earlier order prepared                               | V    | `room-reuse.ts`                       | reused, `room-ready` with `reused` true     | ADRU-21, ADRU-27                                            |
| Module list changed or a built file missing                            | I    | `room-reuse.ts`                       | prepared again in place                     | ADRU-23, ADRU-24                                            |
| Forged `.git` file in a room                                           | I    | `git-admin.ts`, the pinned git folder | a room of the own run is used               | ADRF-02, ADRF-03 in `apps/cli/test/room-forged-git.spec.ts` |
| Mark write fails after the add                                         | X    | `room.ts`                             | plain remove, the failure names both faults | ADRM-31                                                     |
| Room with a changed path, a process or unpushed commits at the removal | I    | `room.ts`                             | `room-kept`                                 | ADRM-07, ADRM-15, ADRM-32                                   |
| Prepare of a room changed a tracked file                               | I    | `prepare.ts`                          | the room is reported as `prepare-failed`    | ADPR-21                                                     |

## W3 The scratch worktree on request

The rows of this step belong to the work order package. See `ze-factory/docs/runner/work-order.md`. The runner reuses a listed clean folder for a base, and it ends an up-front scratch that fails with an order that has no scratch file.

## W4 Prepare

| Scenario                                                            | Kind | Handled by                                                                          | End state                                                  | Test id                   |
| ------------------------------------------------------------------- | ---- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------- |
| All five steps pass                                                 | V    | `prepare.ts`                                                                        | ready                                                      | ADPR-01                   |
| A step fails once                                                   | I    | `stepOutcome`                                                                       | retried                                                    | ADPR-02                   |
| A step fails twice                                                  | I    | `stepOutcome`                                                                       | `prepare-failed: <command>`                                | ADPR-04                   |
| Graph error of the build tool, website absent                       | X    | `graphAttempt`                                                                      | step skipped or failed                                     | ADPR-09 to ADPR-18        |
| No `.husky/_/pre-push` after the steps                              | I    | `afterSteps`                                                                        | failed                                                     | ADPR-03                   |
| A step hangs                                                        | X    | step limit (`limitMs`)                                                              | `prepare-failed: <command> (time limit <n> min)`, no retry | ADPR-19, ADPR-20          |
| A step changes a tracked file                                       | X    | `dirtyCause`                                                                        | `prepare-failed: prepare changed tracked files (<paths>)`  | ADPR-21                   |
| A model changed a file before prepare, prepare changes nothing more | V    | `dirtyCause`                                                                        | ready                                                      | ADPR-22                   |
| Status cannot be read before or after                               | X    | `trackedOf`                                                                         | `prepare-failed: the status ... cannot be read`            | ADPR-23                   |
| No git port given                                                   | V    | `prepareWorktree`                                                                   | no status read, as before                                  | ADPR-24                   |
| Disk full or the command is missing                                 | X    | exec error                                                                          | `prepare-failed`                                           | ADPR-06, ADPR-07          |
| Stop during a step                                                  | X    | `attemptOf`                                                                         | stopped                                                    | ADPR-05, ADPR-08, ADPR-13 |
| Heavy queue wait                                                    | V    | `queuedExec` (the runner life package)                                              | waits, dropped on abort                                    | `domain/heavy-queue/test` |
| Branch scripts run in prepare                                       | I    | by design: the steps run branch code with an environment that holds no GitHub token | accepted                                                   | ADPR-01 (the environment) |

## W5 The end of the own worktree

| Scenario                                     | Kind | Handled by        | End state                                           | Test id                                                 |
| -------------------------------------------- | ---- | ----------------- | --------------------------------------------------- | ------------------------------------------------------- |
| Completed, clean, pushed                     | V    | the finish        | removed                                             | FIN-33 in `domain/director/test/finish.spec.ts`         |
| Failed with work or unpushed commits         | V    | the finish        | kept, with the reason                               | FIN-41                                                  |
| Mark missing or of another run               | I    | the finish        | kept                                                | FIN-72 in `domain/director/test/finish-scratch.spec.ts` |
| A process works in it                        | X    | the finish        | kept                                                | FIN-72                                                  |
| Build daemon of the worktree                 | V    | `daemon.ts`       | TERM to the verified daemon                         | FIN-33, ADWT-83                                         |
| The harness did not exit                     | X    | `finish-close.ts` | kept whole, the slot needs a person                 | FIN-80 in `domain/director/test/finish-end.spec.ts`     |
| Commits that the remote branch does not hold | V    | `unpushedCount`   | count against `origin/<branch>`, else `origin/main` | UNP-01, UNP-02, UNP-03                                  |

## W6 The end of a scratch worktree

| Scenario                                           | Kind | Handled by         | End state                              | Test id                                                  |
| -------------------------------------------------- | ---- | ------------------ | -------------------------------------- | -------------------------------------------------------- |
| Dirty detached scratch                             | V    | `scratch-save.ts`  | patch proved, forced remove            | FIN-70, ADSS-01, ADSP-02                                 |
| Forced removal only for a proved patch             | S    | `scratch-save.ts`  | none                                   | FIN-72, FIN-73                                           |
| Scratch with a rebase, merge or bisect in progress | S    | `operation.ts`     | kept for good, never aborted           | FIN-79, ADSP-10                                          |
| Forced removal fails after the patch               | X    | `scratch-save.ts`  | kept, the reason names the patch       | ADSS-09                                                  |
| Git error during one scratch                       | X    | `scratch-prune.ts` | kept with the reason, the others go on | ADSP-08                                                  |
| `reset --hard`, `clean`, branch delete, stash      | S    | no code runs them  | none                                   | the scan of `ze-factory` in `packages/tools/repo-checks` |

## W7 The start

| Scenario                                     | Kind | Handled by         | End state                  | Test id                                                  |
| -------------------------------------------- | ---- | ------------------ | -------------------------- | -------------------------------------------------------- |
| Owned empty leftovers of ended runs          | V    | `pruneLeftovers`   | removed, one event each    | ADLS-01 in `domain/director/test/leftover-start.spec.ts` |
| Live run, unknown run, other instance        | I    | `standing.ts`      | untouched                  | ADLS-04, ADLS-05, ADWT-85                                |
| Empty leftover with an operation in progress | X    | `pruneOne`         | untouched                  | ADWT-68                                                  |
| Dirty scratch of an ended run                | V    | `scratch-prune.ts` | patch, then forced removal | ADSP-02                                                  |
| Git error on one worktree                    | X    | `attemptGit`       | skipped, the prune goes on | ADLS-03, ADSP-08                                         |
| State unreadable                             | X    | `standing.ts`      | nothing pruned             | ADWT-93                                                  |

## W8 The git calls

The rules are in `ze-factory/docs/runner/git-calls.md`. The tests are in `ze-factory/adapters/git/test` unless the row names another folder.

| Scenario                                                      | Kind | Handled by                   | End state                                     | Test id                                       |
| ------------------------------------------------------------- | ---- | ---------------------------- | --------------------------------------------- | --------------------------------------------- |
| Every call carries the hardened words, the main clone too     | S    | `hardenedRaw`                | the words are on every call, once             | ZGH-01 to ZGH-08                              |
| The self-check of a worktree                                  | S    | `self-hardened.ts`           | pinned, hardened, config check                | WRH-01 to WRH-05 in `apps/worker-report/test` |
| The gate reads the foreign commits of a branch                | S    | `listCommits`                | hardened read, full shas                      | ZGM-05                                        |
| Filters, merge and diff drivers, credential, rewrite, proxy   | I    | the config check             | `git-config-refused`, no code runs            | ZGC-01 to ZGC-07                              |
| Main-clone calls share the config of a model                  | I    | words, pin and check on main | same as a worktree call                       | ZGH-02, ZGH-10                                |
| Replace refs of a model                                       | I    | `--no-replace-objects`       | the real commit is read                       | ZGH-04                                        |
| `core.worktree` redirect                                      | I    | pin of the main clone        | the main clone is read                        | ZGH-10                                        |
| gpg on `log` and on a fast-forward merge                      | I    | the words                    | no gpg program runs                           | ZGH-05                                        |
| A status of the runner and the index of the model             | X    | `GIT_OPTIONAL_LOCKS=0`       | the index is untouched                        | ZGE-03                                        |
| Runner variables `GIT_*` and tokens                           | I    | the minimal environment      | gone                                          | ZGE-01, ZGE-02                                |
| Origin of another repository, another host or with a password | I    | the url check                | `remote-refused-url`, no userinfo in the text | ZGN-02                                        |
| An `ext::` or other protocol through a rewrite                | I    | `GIT_ALLOW_PROTOCOL`         | refused                                       | ZGN-03                                        |
| An ssh command of the model                                   | I    | `GIT_SSH_COMMAND`            | the command of the owner runs                 | ZGN-04                                        |
| A key written between the check and the call                  | X    | residual                     | closed only with `sandboxWorkOrders`          | `git-calls.md`                                |
