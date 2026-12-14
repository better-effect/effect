# Worktree

- Never work in the main checkout.
- The name of the worktree of a claim is `<state of your claim>-<n>`, for example `red-review-685`, also when a worktree of an earlier state of the issue exists. When the name is taken, add `-2`, then `-3`. Join the change into the new worktree to its creation with `&&`. When the creation fails, a folder of that name can still exist from an earlier run, and the change of folder then succeeds into it: a run on #358 started a merge in the worktree of an earlier run (14 Dec).
- Make your worktree inside the main clone, under its `.worktrees/` directory. If this session is already in a linked worktree, use the original clone's `.worktrees/` directory: <action>vcs:main-clone-root</action> prints its root. Run <action>vcs:add-worktree</action> from there.
- A branch `issue-<n>` exists only on the remote: make the worktree on it with <action>vcs:add-worktree</action>. The action makes the local branch from the remote one.
- Read the process files (`AGENTS.md`, `ai-sdlc/`) in the main checkout on main, not in your worktree. An old branch can lack them or hold an old copy.
- Before you make the worktree, compare a local branch `issue-<n>` with the remote branch `issue-<n>`. A code review made the worktree on the local branch first and found an unpushed commit of another session in it (#839, 14 Dec). The upstream that the local branch tracks (for example `origin/main`) does not matter. Count its own commits with <action>vcs:count-own-commits</action>.
- No branch `issue-<n>` exists, local or on the remote: create it from main with <action>vcs:add-worktree-new-branch</action>.
- A local branch `issue-<n>` holds commits that are not on the remote: another session made them. Do not use or delete that branch. Make a detached worktree on the remote branch with <action>vcs:add-worktree-detached</action>, and push with <action>vcs:push-detached</action>.
- A local branch `issue-<n>` is checked out in another worktree (the worktree command refuses it as already used). Do not use or remove that worktree. Make a detached worktree on the remote branch with <action>vcs:add-worktree-detached</action>, and push with <action>vcs:push-detached</action>.
- A local branch `issue-<n>` is behind the remote one and holds no commit of its own: make the worktree on it with <action>vcs:add-worktree</action>, then fast-forward it in the worktree with <action>vcs:fast-forward</action>.
- A branch `issue-<n>` that holds no commit of its own and sits on an older main: fast-forward it to main in the worktree with <action>vcs:fast-forward</action>, with the branch `main`.
- A local branch `issue-<n>` exists, the remote branch does not, and the local branch holds no commit that is not on main: make the worktree on it with <action>vcs:add-worktree</action>, then fast-forward it to main with <action>vcs:fast-forward</action>, with the branch `main`.
- A worktree for the item already exists under `.worktrees/`. When a process runs in it, another run is alive: see `ai-sdlc/common-knowledge/claiming/claiming-work.md`. Otherwise an earlier run left it. When that run was yours and its claim is still yours, continue in it. Else do not use its uncommitted edits and do not remove it: make your own worktree with your own name and the suffix `-2`, from the remote branch.
- A new worktree has no `node_modules` and no build. Before the first test, commit or gate in it, set it up as step 2 of `ai-sdlc/common-knowledge/claiming/worktree-and-pull-request-flow.md` says: <action>build:install</action>, <action>build:build-lint-plugin</action>, <action>build:sync-website</action>.
- Before the first push from a worktree, install the hooks with <action>build:install-hooks</action>.
- Run each command that writes files, <action>vcs:take-files-from</action> too, in your own worktree, never in the main checkout. A copy of a spec file into the main checkout left an untracked file there (#677, 13 Dec). When it happened, remove only the files that your command wrote, and check that they are gone.
- Never make a second clone, a copy of the repository, or a worktree outside the main clone.
- Remove your worktree with <action>vcs:remove-worktree</action> when you finish.
- The worktree uses the pinned versions of the toolchain setup file.
- A read-only task (a question, a report) needs no worktree.
- A step that only posts comments or changes labels needs no worktree: for example a missed hand-off, or a PR returned for a failed check. The release then has no worktree to remove.
- A plan review that runs only read-only commands needs no worktree; review from the main checkout on `origin/main`.
- A script that only reads files and writes nothing, for example an AST probe of the tree or <action>build:plan-base-check</action>, is a read of the code: run it from the main checkout on `origin/main`. A command that builds, lints, tests, installs or writes a file (a temporary file too) is a measurement and uses a scratch worktree. A plan round of #3118 had to guess which one a read-only probe is (14 Dec).
- A plan round that edits only the issue body and the comments needs no worktree. A plan round that runs a command on the code needs one.
- A folder under `.worktrees/` that <action>vcs:list-worktrees</action> does not show is not a worktree: commands in it act on the main checkout. Do not use it and do not remove it. Use the name with the suffix `-2`.
- A plan round that runs a command only to measure code uses a detached scratch worktree on `origin/main`, named `.worktrees/plan-<n>-scratch`; it does not change or push the issue branch. A measurement on the GREEN commit of a plan gap uses the same name, detached on `origin/issue-<n>` (<action>vcs:add-worktree-detached</action>) (#1824, 14 Dec). Do not use the worktree of your session as the scratch worktree, also when it is detached on `origin/main` and clean. The other runs of your slot start in the same worktree, and a run of the slot changed files in it during a measurement. No check tells a shared worktree at the start. A new scratch worktree costs about 10 minutes of install and build. Put each temporary script and config of a measurement in the scratch worktree. A config that loads a lint plugin goes in its root folder: the lint tool reads the path of a plugin from the folder of the config file, and a config in another folder loads nothing. Do not use the shared system temp folder. A measurement needs no commit: the changed-lint check and the other gates read the uncommitted tree. When a commit is necessary, commit with the hooks. A commit without the hooks is forbidden, also a commit that you never push. Give a token to a command through the environment (<action>tracker:export-token</action>), never on the command line: a command line shows in the process list. A plan review that runs the checks of the plan again uses a scratch worktree in the same way, named `.worktrees/plan-review-<n>-scratch`, and removes it after the verdict. Remove your scratch worktree with <action>vcs:remove-scratch-worktree</action>: its throwaway edits make <action>vcs:remove-worktree</action> refuse it (#328, 14 Dec).

<setup>

- `ai-sdlc/setup/toolchain.md`
- `ai-sdlc/setup/vcs.md`
- `ai-sdlc/setup/build.md`
- `ai-sdlc/setup/tracker.md`

</setup>
