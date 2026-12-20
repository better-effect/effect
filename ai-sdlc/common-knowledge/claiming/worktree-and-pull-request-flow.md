# Worktree and pull request flow

The runner does each step of this flow, except where a step names the worker.

1. The runner makes the worktree with <action>vcs:add-worktree</action>, from the main clone (<action>vcs:main-clone-root</action>). RED creates the branch through the claim first, and later stages check it out.
2. The runner sets up the worktree: first what this repository needs there (`ai-sdlc/repository/knowledge/checks.md`), then <action>build:install</action>, <action>build:build-lint-plugin</action> (lint hosts load the built plugin), <action>build:sync-website</action> (the website lint in the pre-push hook needs the generated `.astro` folder) and <action>build:install-hooks</action>. It marks the worktree with the run id (<action>vcs:mark-worktree-run</action>).
3. The worker commits with explicit paths and with the hooks. RED: one `test(...)` commit. GREEN: one or more `feat(...)` / `fix(...)` commits. No amend, no force push.
4. The runner runs the gates, then <action>vcs:push-branch</action>, when the result asks for a `push` effect. Another session can push to `issue-<n>` during the claim, for example a merge of main. Before the push, the runner fetches the branch. When it holds commits that the worktree does not have, the runner stops the push and gives the work order back with the gate failure.
5. RED opens the PR as a draft ("open the draft pr"). GREEN marks it ready ("mark the pr ready"). A plan with no RED files: GREEN opens it ready ("open the pr without tests"). The worker asks for each one with an effect. The runner does it.
6. After `VERDICT: APPROVED`: "approve code" or a removed step, then "queue a merge" or a removed step. The merge queue merges, or ejects ("return a pr that failed to merge").
7. The runner removes the worktree when the outcome of the run removes it (<action>vcs:remove-worktree</action>): `ai-sdlc/common-knowledge/claiming/runs-and-slots.md`.

## The choice of the worktree

- The name of the worktree of a claim is `<state of the claim>-<n>`, for example `red-review-<issue>`, also when a worktree of an earlier state of the issue exists. When the name is taken, add `-2`, then `-3`.
- The worktree is under the `.worktrees/` folder of the main clone. There is no second clone, no copy of the repository and no worktree outside the main clone.
- A branch `issue-<n>` exists only on the remote: the runner makes the worktree on it with <action>vcs:add-worktree</action>.
- Before the runner makes the worktree, it compares a local branch `issue-<n>` with the remote branch `issue-<n>`, with <action>vcs:count-own-commits</action>. The upstream that the local branch tracks does not matter.
- No branch `issue-<n>` exists, local or on the remote: the runner creates it from main with <action>vcs:add-worktree-new-branch</action>.
- A local branch `issue-<n>` holds commits that are not on the remote: another session made them. The runner does not use or delete that branch. It makes a detached worktree on the remote branch with <action>vcs:add-worktree-detached</action> and pushes with <action>vcs:push-detached</action>.
- A local branch `issue-<n>` holds commits that are not on main, and no remote branch `issue-<n>` exists: a run without a claim left them. The runner does not use, push or delete that branch. It makes a detached worktree on `origin/main` and pushes with <action>vcs:push-detached</action>. The trace note names the left branch and its commit.
- A local branch `issue-<n>` is checked out in another worktree: the runner does not use or remove that worktree. It makes a detached worktree on the remote branch and pushes with <action>vcs:push-detached</action>.
- A local branch `issue-<n>` is behind the remote one and holds no commit of its own: the runner makes the worktree on it, then fast-forwards it with <action>vcs:fast-forward</action>.
- A branch `issue-<n>` that holds no commit of its own and sits on an older main: the runner fast-forwards it to main with <action>vcs:fast-forward</action>, with the branch `main`.
- A worktree for the item already exists under `.worktrees/`: the runner uses it only as `ai-sdlc/common-knowledge/claiming/runs-and-slots.md` (The worktree of a run) says. Otherwise it keeps its uncommitted edits and makes a new worktree with the suffix `-2`, from the remote branch.
- A folder under `.worktrees/` that <action>vcs:list-worktrees</action> does not show is not a worktree. The runner does not use it and does not remove it. It uses the name with the suffix `-2`.

## No worktree and scratch worktrees

- A plan, a plan review, a decision, a merge, a missed hand-off and a PR returned for a failed check start with no worktree. A step that only posts comments or changes labels needs none.
- A scratch worktree is detached. Its name is `<state>-<n>-scratch`, in the folder `scratch/<run id>` of the folder `.worktrees`. Its base is `origin/main`, `origin/issue-<n>`, or `origin/issue-<n>` with <action>vcs:merge-main-no-commit</action>. The runner makes it when a result asks for it. In plan and plan review it also makes one at `origin/main` before the order. It marks each one with the run id and sets it up as in step 2.
- The runner never gives the worktree of a slot as a scratch worktree. A new scratch worktree costs about 10 minutes of install and build.
- Before the removal of a scratch worktree, the runner stops the daemon of the build tool in it (<action>build:stop-daemon</action>): a daemon of a removed worktree keeps a stale project graph. It removes the scratch worktree with <action>vcs:remove-scratch-worktree</action>.
- A command that needs a token gets it through the environment (<action>tracker:export-token</action>), never on the command line. A worker session gets no token.

Gate inputs under `ai-plans/`:

- `ai-plans/rows` (behaviour ledger rows, read by the behaviour-coverage tool) is **tracked in version control**. The rows map ids to tests. RED writes no feature file.
- Everything else in `ai-plans/` stays ignored by version control. `ai-plans/.frozen` (old hash manifests) is no longer needed. The old task files, plans and handoffs are archived on Drive (`ai-plans--final.tgz`, job-state folder). Each issue names the task ids it replaces.

<setup>

- `ai-sdlc/setup/vcs.md`
- `ai-sdlc/repository/setup/build.md`
- `ai-sdlc/setup/tracker.md`

</setup>
