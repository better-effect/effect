# Worktree

- Never work in the main checkout.
- Work only in the worktree or the scratch worktree that your work order names.
- Read the process files (`AGENTS.md`, `ai-sdlc/`) in the main clone on main, not in your worktree. An old branch can lack them or hold an old copy.
- The director runs each command that writes files, in a worktree and never in the main clone. When a file of the main clone changed by a command, report it: do not remove it yourself.
- Commit with the hooks and with explicit paths. A commit without the hooks is forbidden, also a commit that you never push.
- A plan, a plan review, a decision and a merge run start with no worktree. A script that only reads files is a read of the code: run it in the main clone.
- A command that builds, lints, tests, installs or writes a file is a measurement. The director runs every measurement: read its report, or ask with a `run-tests` or a `run-target` request. A worker model runs none. A new scratch worktree costs about 10 minutes of install and build, so ask for one only when you need to read code in it. When you have none, ask for one with the outcome `needs-input`, with its base: main, the issue branch, or the issue branch merged with main.
- A measurement that needs a temporary edit goes into the `patch` of a `run-tests` or a `run-target` request. The director applies it in a scratch worktree and discards it. Put each other temporary file into the run folder. Do not use the shared system temp folder.
- A measurement needs no commit: the director runs the changed-lint check and the other gates on the uncommitted tree.
- Do not link the dependency folder of the main clone into a worktree: the workspace packages then resolve into the main clone, and the checks read the code of the main clone.
- In red and green, the runner merges main into your branch before your run when the branch has commits of its own and the merge has no conflict. Your work order then names the merge commit. Keep it. Do not merge main again. A merge with a conflict stays your work.
- The worktree uses the pinned versions of the toolchain setup file.

<setup>

- `ai-sdlc/repository/setup/toolchain.md`

</setup>
