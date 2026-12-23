# Runner: the git calls

Package: `ze-factory/adapters/git`. The tool `worker-report` (`ze-factory/apps/worker-report`) uses the same helpers for its self-check. This file states how a git call of the runner is built, what it refuses and what it cannot close. The worktree steps that call git are in `ze-factory/docs/runner/worktrees.md`.

## Why a call is hardened

A model works in a worktree that the runner later reads with git. The folder `.git` of the main clone and the admin folder of the worktree are writable for the model (`ze-factory/domain/director/src/wiring-place.ts`). A model can so write a key of the config, a replace ref, an attribute file or a hook, and a plain `git status` of the runner would then run a program of the model. Each rule below closes one such channel. Each rule has a test with real git in a temp folder, and no test touches the main clone or a worktree of this repository.

## The call

Every call of the git port goes through one function, `hardenedRaw` in `ze-factory/adapters/git/src/git-call.ts`. It builds the words and the environment. A caller can add to the environment only `GIT_INDEX_FILE`, `GIT_ATTR_NOSYSTEM` and `NX_CACHE_DIRECTORY`, and the hardened variables always win over the call (ZGE-05). A caller word list is never read by the hardened part, so no caller can weaken a word.

1. The pin. A call in a worktree gets `--git-dir=<admin> --work-tree=<folder>`. The admin folder is the folder under `<common>/worktrees/` whose file `gitdir` names `<folder>/.git`. A folder that the main clone does not list, and a `.git` file that points elsewhere, fail with the `GitError` "the git folder of <folder> is not one that the main clone lists for it", and no verb runs. A call in the main clone gets `--git-dir=<common> --work-tree=<main clone>`, so a `core.worktree` key of a model cannot move the read or the checkout (ZGH-09, ZGH-10, ZGH-11).
2. The words. After the pin and before the verb the call carries `HARDENED_WORDS`:

| Word                              | What it closes                                                                              | Test   |
| --------------------------------- | ------------------------------------------------------------------------------------------- | ------ |
| `--no-replace-objects`            | a replace ref of a model, which changes what a read of a commit sees                        | ZGH-04 |
| `-c core.hooksPath=/dev/null`     | every hook, also `reference-transaction` on a fetch and `post-checkout` on `worktree add`   | ZGH-02 |
| `-c core.fsmonitor=false`         | the fsmonitor program                                                                       | ZGH-03 |
| `-c gc.auto=0`                    | a background `gc --auto` after a merge or a fetch, a process that the runner does not track | ZGH-06 |
| `-c maintenance.auto=false`       | the same for `maintenance run --auto`                                                       | ZGH-06 |
| `-c submodule.recurse=false`      | the update of a submodule on a checkout                                                     | ZGH-07 |
| `-c log.showSignature=false`      | a gpg program on `log`                                                                      | ZGH-05 |
| `-c merge.verifySignatures=false` | a gpg program on `merge --ff-only`                                                          | ZGH-05 |
| `-c push.gpgSign=false`           | a gpg program (`gpg.program`) on a push, and a push that fails for a missing nonce seed     | ZGP-09 |

A call that already has a word keeps it once, and a call that has all of them is not changed (ZGH-08). Each key is a variable that the installed git documents in `git help --config`. The test ZGH-14 reads that help and fails when git drops a key.

3. The verb words. Every `diff` and `changedFiles` has `--no-ext-diff --no-textconv` (ZGH-13). Every `status`, `strayStatus`, `diff`, `diffCached` and `diffWorking` also has `--ignore-submodules=dirty`, because a status or a diff of the default mode starts the filter of the nested repository that a gitlink of the model names (ZGH-15). The test ZGH-16 proves which value stops the filter: `none` and `untracked` run it, `dirty` and `all` do not. The runner takes `dirty`, so a nested repository that is only dirty shows no change, and a changed commit of the gitlink still shows. `fetch` has `--no-recurse-submodules`. The push has `--no-recurse-submodules --porcelain`.
4. The environment. The exec of the host merges a patch onto the process environment, so `hardenedEnvironment(base, network)` sets every key of the base to `undefined` and adds back only these:

- kept when set: `PATH`, `HOME`, `XDG_CONFIG_HOME`, `TMPDIR`, `USER`, `LOGNAME`;
- fixed: `LC_ALL=C`, `GIT_TERMINAL_PROMPT=0`, `GIT_OPTIONAL_LOCKS=0`, `GIT_NO_LAZY_FETCH=1`;
- for a network call, also kept: `SSH_AUTH_SOCK` and the proxy variables in both cases. No token variable is kept for any call, so `GH_TOKEN`, `GITHUB_TOKEN` and the like are in the environment of no git child of the runner and no git child of `worker-report` (ZGE-04, WRH-08);
- for a network call, also fixed: `GIT_ALLOW_PROTOCOL=<the one protocol of the remote>` and, for `ssh`, `GIT_SSH_COMMAND`.

Every other variable is gone: `GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE`, `GIT_CONFIG_COUNT`, `GIT_CONFIG_PARAMETERS`, `GIT_EXTERNAL_DIFF`, `GIT_ASKPASS`, `GIT_PAGER`, `GIT_EDITOR`, `GIT_TRACE*`, `GIT_REPLACE_REF_BASE`, `NODE_OPTIONS`, every token and the rest (ZGE-01, ZGE-02, ZGE-04). `GIT_OPTIONAL_LOCKS=0` keeps a status of the runner from rewriting the index of the model, which would race the own index writes of the model (ZGE-03).

## The config check

Before every call that can start a driver or a transport the port runs `git config --list --show-scope -z` (`CONFIG_LIST_ARGS`) with the same pin and words. The call is: `status`, `ignored`, `strayStatus`, `diffCached`, `diffWorking`, `diff`, `changedFiles`, `merge`, `mergeCheck`, `addWorktree`, `removeWorktree`, `standOn`, `restorePaths`, the stage calls, `fetch`, `remoteHead`, `pushSha` and the old `push`. `removeWorktree` also checks the config of the worktree that it removes, because the removal runs `git status` of that worktree (ZGH-18). The check reads only the scopes `local` and `worktree`. It follows includes, and a key of an included file shows the scope of the file that includes it (ZGC-04). It refuses these keys, in any case:

| Pattern                                                                                                                                                   | Channel                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `filter.<name>.clean`, `.smudge`, `.process`                                                                                                              | a filter, also when `info/attributes` names it (ZGC-07)                                                                  |
| `diff.external`, `diff.<name>.command`, `diff.<name>.textconv`                                                                                            | an external diff, a textconv program                                                                                     |
| `merge.<name>.driver`                                                                                                                                     | a merge driver (`merge --ff-only`, `mergeCheck`)                                                                         |
| `credential.helper`, `credential.<url>.helper`                                                                                                            | a helper of the model on a fetch or a push                                                                               |
| `url.<base>.insteadOf`, `url.<base>.pushInsteadOf`                                                                                                        | a rewrite of the address                                                                                                 |
| `http.proxy`, `proxyAuthMethod`, `extraHeader`, `sslVerify`, `sslCAInfo`, `sslCAPath`, `sslCert`, `sslKey`, `cookieFile`, `curlOptResolve` (also per url) | a proxy, a header, a certificate                                                                                         |
| `include.path`, `includeIf.<condition>.path`                                                                                                              | a file of the model with any key                                                                                         |
| `core.askPass`, `core.gitProxy`, `core.alternateRefsCommand`                                                                                              | a prompt program, a proxy command, a program that a fetch or a push starts to list refs of an alternate (ZGC-08, ZGH-17) |
| `lfs.standaloneTransferAgent`, `lfs.customTransfer.<name>.path`, `lfs.extension.<name>.clean`, `.smudge`                                                  | a transfer agent or an extension of git-lfs (ZGC-08)                                                                     |

A finding fails the call with a `GitError` whose message has one of two forms. The scope `local` is the config that every worktree shares, which is the config of the main clone, so the message is `git-config-refused: main-clone: <key>`. It is runner-wide: every checked call of every slot fails with it until the owner removes the key. The scope `worktree` is the `config.worktree` of one worktree, so the message is `git-config-refused: worktree <key> in <folder>`, and it ends only the run of that worktree. The value is never in the message, in a log or in an event, because a helper value can hold a secret (ZGC-05). The exported constants `MAIN_CLONE_REFUSED` and `WORKTREE_REFUSED` of `ze-factory/adapters/git/src/index.ts` name the two prefixes. What the runner does:

- At the start, the check `4b main clone config` of `ze-factory/apps/cli/src/checks.ts` reads `configFindings` of the main clone. A finding stops the start, names each key with its scope, and gives one `git config --unset-all` line per key as the fix (AD-CHK-44, AD-CHK-45).
- During a run, a message that starts with `git-config-refused: main-clone:` (or `remote-refused-url:`) is a fault of the runner and not of the model: the director must not count it against the run and must drain. The message is `error.message` of the `GitError` in the failure channel of the call. The director reads it by prefix on two paths: a push (`defectOf` in `ze-factory/domain/effects/src/git-words.ts`) and a git call of a gate (`runnerFaultCause` in `ze-factory/domain/gates/src/gate-fault.ts`, GRF-01 and GRF-02). Both end the run as `defect: <message>`, which the finish keeps as it is (GST-05C). A git call of the order step ends with its own worktree or launch cause, which is a cause of the agent-director as well, and no failure of the model is counted for it.
- A message that starts with `git-config-refused: worktree` ends only that run as `failed` with a cause on the side of the model. The worktree is kept with all its content, and the runner changes nothing in the config file of the model. A leftover whose read fails with this prefix is kept with that reason (`kept` of `readWorktreeFacts`, ADWT-102) and is never reused, so the next claim of the item takes the next suffix, and a model cannot park an item for ever. A key that a word overrides (`core.hooksPath`, `core.fsmonitor`, `core.worktree`, `core.sshCommand`, `gc.*`, `submodule.recurse`, `log.showSignature`, `merge.verifySignatures`) is not refused, so the hooks path of the owner clone passes. The global and the system config are not read, because they are the config of the owner (ZGC-06). The check runs for each call and keeps no cache, so the window of the race below is one process start.

Attributes stay on. An attribute alone runs no code: a filter, a diff driver or a merge driver needs a config key with a command, and the check refuses those keys. Turning attributes off would change the line ends and the result of `worktree add` and `merge --ff-only` in a repository that uses `text` or `eol`, and `--attr-source` does not cover `info/attributes` of the common folder. The stage calls of the scratch save keep their own words that turn attributes off (`ze-factory/adapters/git/src/git-stage.ts`).

## The network

`GitInput.network` names the remote. It is `{ kind: 'repository', repository: '<owner>/<name>' }` in production and `{ kind: 'url', url }` in a test with a local bare remote. A port with no network fails `fetch`, `remoteHead` and `pushSha` with `remote-unknown: the git port has no network` (ZGN-06).

- For a repository, the first network call reads `remote.origin.url` of the main clone once and accepts only `https://github.com/<repository>(.git)?`, `git@github.com:<repository>(.git)?` and `ssh://git@github.com/<repository>(.git)?`. The repository name is compared in any case. Another host, another repository, a user with a password or any other form fails every network call with `remote-refused-url: <url without userinfo>` (ZGN-01, ZGN-02). The call then runs on the URL itself, not on the name `origin`.
- The protocol is the one protocol of the URL in `GIT_ALLOW_PROTOCOL`. A `url.<x>.insteadOf` rewrite to `ext::` in the global config runs nothing (ZGN-03).
- The ssh command is the variable `GIT_SSH_COMMAND` of the runner when it is set, else the value of `core.sshCommand` of the scope `global` or `system`, else `ssh`. A `core.sshCommand` in the local config is not run, because the variable beats the key (ZGN-04).
- `fetch` is `fetch --prune --no-recurse-submodules <url> <refspec>`. The default refspec is `+refs/heads/*:refs/remotes/origin/*`. A plain branch name becomes `+refs/heads/<b>:refs/remotes/origin/<b>`. A name that starts with `pull/` or `refs/` passes through. A lock error is tried again a few times (ZGN-05).
- `remoteHead` is `ls-remote <url> refs/heads/<branch>`.
- `remoteRefs(pattern)` is `ls-remote <url> <pattern>` and gives the ref names, sorted. The pattern must start with `refs/` and hold only word characters, `.`, `/`, `-` and `*`, else the call fails with `remote-refs-pattern-refused` before git runs. The runner lists its claim refs with `remoteRefs('refs/heads/claim/*')` (`claimRefs` of the tracker takes it as `TrackerInput.remoteRefs`). It goes through the same guard, pinned url, words and environment as `remoteHead`: no token reaches it and no `core.sshCommand` of the clone runs (ZRR-01 to ZRR-06). No source file of ze-factory outside `ze-factory/adapters/git` starts the program `git` through a plain call: the guard spec `GXG-01` in `ze-factory/apps/cli/test/git-exec-guard.spec.ts` fails on one. Two files are listed in it: the hardened copy of the self-check of worker-report, and the local `rev-parse` of the process root of the telemetry, which has a short environment of its own and no network.
- `pushSha({ sha, branch, adopted? })` pushes one commit to one branch of the URL from the main clone with `--porcelain --no-recurse-submodules --no-follow-tags`. The flag `--no-follow-tags` beats a `push.followTags` key of the clone, so an annotated tag on the commit is never sent with the branch (ZGP-12). It takes a 40-character sha and a branch name and it checks the form of both before any push starts. It accepts only a branch that matches `issue-<n>` or equals `adopted`, which the caller passes from the record of an adopted branch. It always refuses `main` and `master`, and the branch that `GitInput.defaultBranch` names. The production wiring reads it once at the start: `readDefaultBranch` in `ze-factory/apps/cli/src/default-branch.ts` runs `gh api repos/<repository> --jq .default_branch` and keeps the answer only when it is a plain branch name, and the start puts it into `StartPlan.defaultBranch` and into the extras of each git port (`gitMakerOf` and `gitInputOf` in `ze-factory/apps/cli/src/main-wiring.ts`, ZFC-21, ADDB-01 to ADDB-03, ADSB-01 to ADSB-03). A read that fails, times out or gives a bad name leaves the input without it, and then only the protected names and the whitelist `issue-<n>` or the recorded adopted branch keep the push away from it, because the head of a PR is never the default branch of its own repository. The extras carry the git times of the config too (`git.callSeconds`, `git.fetchSeconds`, `git.pushMinutes`). The port never reads `refs/remotes/origin/HEAD`, because a model can write that ref (ZGP-07). Each refusal is `push-input-invalid`. A push by an explicit URL does not move the local tracking ref, so after a push that worked the port runs `update-ref refs/remotes/origin/<branch> <sha>`, and the finish does not count the pushed commits as unpushed (ZGP-01). When that `update-ref` fails, the push has landed, and the error is the word `push-tracking-failed`: the caller must read it as pushed and may warn (ZGP-08). The `GitError` message is one of the plain words `push-input-invalid`, `remote-moved`, `remote-refused`, `push-content-refused`, `push-auth`, `push-timeout`, `push-tracking-failed` and `push-failed`. The word `push-content-refused` is for a remote text with `GH013` (push protection, a rule violation such as a secret) or `GH001` (a size limit) and it is checked before `remote-refused` (ZGP-11). The class of a failure reads the message by equality, so the words carry no extra text. The standard error is cut at 4096 characters (ZGP-02 to ZGP-05).

## The merge check

`mergeCheck(ours, theirs)` runs in the main clone and runs `merge-tree --write-tree --name-only --no-messages`. It writes objects and moves no ref. The first line of the output must be a tree id of 40 hexadecimal characters. Exit 0 is a clean merge and exit 1 with a tree id is a conflict with the listed files. Any other output is `merge-check-failed`, because git 2.50.1 also exits 1 for an unknown ref, against its manual. A ref that starts with `-` fails with `ref-invalid: <ref>` (ZGM-01 to ZGM-04). `listCommits(cwd, range)` takes a typed range with the commit to include, the commits to exclude and a flag for merges, and it gives full shas, newest first (ZGM-05). A gate that wants the foreign commits of a branch reads them with it, so no runner call merges, commits or aborts in a worktree of a model. `parentsOf(cwd, sha)` runs `rev-list --parents -n 1 <sha> --` and gives the parents of a commit in order: two for a merge, one for an own commit, none for the root. An unknown commit fails, and a name that starts with `-` fails with `ref-invalid`. `revParse` always asks for a commit, so it gives nothing for `<sha>^{tree}`: a caller that needs the parents of a merge uses `parentsOf`, never a rev expression (ZGM-06). The contract cases `GCT-01` to `GCT-14` of `ze-factory/support/testkit/src/git-contract.ts` run against the real port in a temporary repository (`ze-factory/apps/cli/test/git-contract.spec.ts`) and against the fake git (`ze-factory/support/testkit/test/git-contract.spec.ts`), so a fake that is more lenient than git is found.

## The self-check of a worktree

`worker-report --self --main-clone <path>` (`ze-factory/apps/worker-report/src/self-hardened.ts`) does not trust the `.git` file of the worktree. It reads the common folder of the main clone, finds the worktree with the same pointer rule as the port (`listedAdminOf`), runs the config check and then runs `status` and `rev-list` with the pin, the words and the minimal environment. A worktree that the main clone does not list gives "the main clone lists no git folder for <path>". A refused key gives "the git config of <path> holds <scope> <key>, a key that can run code". Both end with exit 1 and name no value (WRH-01 to WRH-05). Without `--main-clone` the old discovery stays, with the same words and environment, and the same config check: a refused key gives the same text and exit 1, and nothing of the worktree is read (WRH-07). The status of the self-check and of the report carries `--ignore-submodules=dirty`, so a nested repository runs no filter with or without the flag (WRH-06). In report mode the list of remote branches is read only when the config of the main clone is clean and `remote.origin.url` is one of the three accepted forms of the repository. The `ls-remote` runs on the URL with `GIT_ALLOW_PROTOCOL` set to its protocol, with the pinned ssh command (the variable `GIT_SSH_COMMAND`, else a global or system key, else `ssh`), and with no token variable, so a local `core.sshCommand` is not run and no token reaches the ssh program (WRH-08, WRH-09). Each git call of `worker-report` stops at 60 seconds, with SIGKILL, and a stopped call reads as failed (WRH-10).

## The commit of a model edit

- `changedPaths(cwd)` runs `git status --porcelain=v2 -z --untracked-files=all --no-renames --ignore-submodules=none` through the checked call: the config check and the pinned git folder come first. It lists each changed path, sorted, with a flag `regular`. A rename is a delete and an add. The flag is false for a link, a submodule, an unmerged file, a mode change, a new executable file and a nested repository. The code is `ze-factory/adapters/git/src/git-edit.ts`.
- `stagePaths(cwd, paths)` runs `git --literal-pathspecs add --all -- <paths>` through the checked call. Each path is one argument. A path that starts with `-` or holds a star is a plain name. A call with no path does nothing.
- `commitStaged(cwd, message)` runs `git commit --no-gpg-sign -m <message>` with `core.hooksPath=/dev/null`. No hook of the repository runs, also when the local config names a hooks path.
- `applyPatch(cwd, patch)` runs `git apply --index --whitespace=error -` with the diff on stdin. A diff that does not match, a path outside the worktree and a trailing space change nothing.
- The proofs are ZGD-01 to ZGD-10 and ZGQ-01 to ZGQ-09.

## What the calls do not close

- The race. A key that a running model writes between the config check and the call is not caught. The window is one process start. Only the confined place closes it: with `"sandboxWorkOrders": true` in `ze-factory/config/ze-factory.json` a work order cannot write the common config. The key is off by default (`ze-factory/docs/runner/sessions.md`), so on a default setup the check lowers the risk and does not remove it.
- The global and system config and the home folder belong to the owner. An unconfined model can write them.
- `core.pager`, `pager.*`, `core.editor` and `sequence.editor` start nothing: the output of the runner is a pipe, and no runner call edits.
- A clone of the owner that holds a refused local key, for example `credential.helper`, `url.*.insteadOf`, `include.path` or the `filter.lfs.*` keys of `git lfs install --local`, stops every checked call, and the message names the key. The owner removes the key or moves it to the global config.
- A remote that is not ssh or https on GitHub is refused.
- A model can hide untracked work from every `status` and `strayStatus` of the runner with `*` in `info/exclude` of the common folder or with `core.excludesFile`. A failed run of another slot can then read as "no work", and a `worktree remove` without force deletes ignored files. Only an unconfined model can write that file, and the confined place closes it. The runner does not refuse it.
- Each exec of the git adapter has its own time limit, and the host stops only the child that the exec started, with TERM and then KILL. The runner sends no signal to a process that it did not start.

## The proofs

The test files are in `ze-factory/adapters/git/test`. They create their own repositories in a temp folder with a time limit that fits a loaded machine (`support/real-git.ts`). The tests of the port in `ze-factory/apps/cli/test` (`git.spec.ts`, `git-model-code.spec.ts`, `git-hooks.spec.ts`) use the scripted helper `support/git-scripted.ts`.

| Channel                                       | Test                   |
| --------------------------------------------- | ---------------------- |
| hooks on fetch and on `worktree add`          | ZGH-02, AGM-03         |
| fsmonitor program                             | ZGH-03                 |
| replace refs                                  | ZGH-04                 |
| gpg on `log` and on a merge                   | ZGH-05                 |
| background gc                                 | ZGH-06                 |
| submodule update on a checkout                | ZGH-07                 |
| forged `.git` file, unlisted folder           | ZGH-09, ZGH-11         |
| `core.worktree` redirect                      | ZGH-10                 |
| external diff and textconv                    | ZGH-13                 |
| the help of git names each key                | ZGH-14                 |
| runner variables                              | ZGE-01 to ZGE-05       |
| config keys that run code                     | ZGC-01 to ZGC-07       |
| remote check, protocol, ssh command           | ZGN-01 to ZGN-06       |
| the push                                      | ZGP-01 to ZGP-10       |
| the list of remote refs                       | ZRR-01 to ZRR-06       |
| no plain git outside the git adapter          | GXG-01 to GXG-05       |
| the same answer of the fake and the real git  | GCT-01 to GCT-16       |
| nested repository, `--ignore-submodules`      | ZGH-15, ZGH-16         |
| lfs keys, alternate refs command, gpg on push | ZGC-08, ZGH-17, ZGP-09 |
| `worktree remove` config check                | ZGH-18, ZGH-19         |
| main clone config at the start                | AD-CHK-44, AD-CHK-45   |
| the merge check                               | ZGM-01 to ZGM-05       |
| changed paths and stage by path               | ZGD-01 to ZGD-10       |
| apply a diff, commit, no hook                 | ZGQ-01 to ZGQ-09       |
| the self-check and the report mode            | WRH-01 to WRH-10       |
