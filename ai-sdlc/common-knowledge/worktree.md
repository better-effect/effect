# Worktree

- Never work in the main checkout.
- The name of the worktree of a claim is `<state of your claim>-<n>`, for example `red-review-685`, also when a worktree of an earlier state of the issue exists. When the name is taken, add `-2`, then `-3`.
- Make your worktree inside the main clone, under its `.worktrees/` directory. If this session is already in a linked worktree, use the original clone's `.worktrees/` directory: <action>vcs:add-worktree</action>.
- A branch `issue-<n>` exists only on the remote: make the worktree on it with <action>vcs:add-worktree</action>. The action makes the local branch from the remote one.
- Read the process files (`AGENTS.md`, `ai-sdlc/`) in the main checkout on main, not in your worktree. An old branch can lack them or hold an old copy.
- Compare a local branch `issue-<n>` with the remote branch `issue-<n>`. The upstream that the local branch tracks (for example `origin/main`) does not matter. Count its own commits with <action>vcs:count-own-commits</action>.
- No branch `issue-<n>` exists, local or on the remote: create it from main with <action>vcs:add-worktree-new-branch</action>.
- A local branch `issue-<n>` holds commits that are not on the remote: another session made them. Do not use or delete that branch. Make a detached worktree on the remote branch with <action>vcs:add-worktree-detached</action>, and push with <action>vcs:push-detached</action>.
- A local branch `issue-<n>` is behind the remote one and holds no commit of its own: make the worktree on it with <action>vcs:add-worktree</action>, then fast-forward it in the worktree with <action>vcs:fast-forward</action>.
- A branch `issue-<n>` that holds no commit of its own and sits on an older main: fast-forward it to main in the worktree with <action>vcs:fast-forward</action>, with the branch `main`.
- A local branch `issue-<n>` exists, the remote branch does not, and the local branch holds no commit that is not on main: make the worktree on it with <action>vcs:add-worktree</action>, then fast-forward it to main with <action>vcs:fast-forward</action>, with the branch `main`.
- A worktree for the item already exists under `.worktrees/`. When a process runs in it, another run is alive: see `ai-sdlc/common-knowledge/claiming/claiming-work.md`. Otherwise an earlier run left it. When that run was yours and its claim is still yours, continue in it. Else do not use its uncommitted edits and do not remove it: make your own worktree with your own name and the suffix `-2`, from the remote branch.
- A new worktree has no `node_modules` and no build. Before the first test, commit or gate in it, set it up as step 2 of `ai-sdlc/common-knowledge/claiming/worktree-and-pull-request-flow.md` says: <action>build:install</action>, <action>build:build-lint-plugin</action>, <action>build:sync-website</action>.
- Before the first push from a worktree, install the hooks with <action>build:install-hooks</action>.
- Never make a second clone, a copy of the repository, or a worktree outside the main clone.
- Remove your worktree with <action>vcs:remove-worktree</action> when you finish.
- The worktree uses the pinned versions of the toolchain setup file.
- A read-only task (a question, a report) needs no worktree.
- A step that only posts comments or changes labels needs no worktree: for example a missed hand-off, or a PR returned for a failed check. The release then has no worktree to remove.
- A plan review that runs only read-only commands needs no worktree; review from the main checkout on `origin/main`.
- A plan round that edits only the issue body and the comments needs no worktree. A plan round that runs a command on the code needs one.
- A folder under `.worktrees/` that <action>vcs:list-worktrees</action> does not show is not a worktree: commands in it act on the main checkout. Do not use it and do not remove it. Use the name with the suffix `-2`.
- A plan round that runs a command only to measure code uses a detached scratch worktree on `origin/main`, named `.worktrees/plan-<n>-scratch`; it does not change or push the issue branch. When this session already runs in its own linked worktree that is detached on the newest `origin/main` and has no uncommitted change, that worktree is the scratch worktree: it is installed and built, and a new one costs about 10 minutes. Afterwards put it back clean on `origin/main`. A worktree that another session shares is not a scratch worktree. A plan review that runs the checks of the plan again uses a scratch worktree in the same way, named `.worktrees/plan-review-<n>-scratch`, and removes it after the verdict.

<setup>

- `ai-sdlc/setup/toolchain.md`
- `ai-sdlc/setup/vcs.md`
- `ai-sdlc/setup/build.md`

</setup>
