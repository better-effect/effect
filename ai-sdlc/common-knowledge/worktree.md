# Worktree

- Never work in the main checkout.
- Work only in the worktree that your work order names. The runner makes it, installs and builds it, marks it with your run id, and removes it at the end of the run.
- Read the process files (`AGENTS.md`, `ai-sdlc/`) in the main clone on main, not in your worktree. An old branch can lack them or hold an old copy.
- Run each command that writes files in your worktree, never in the main clone. When it happened, remove only the files that your command wrote, and check that they are gone.
- Commit with the hooks and with explicit paths. A commit without the hooks is forbidden, also a commit that you never push.
- Never make a clone, a copy of the repository or a worktree, and never remove a worktree. The runner does it.
- A plan, a plan review, a decision and a merge run start with no worktree. A script that only reads files is a read of the code: run it in the main clone.
- In plan and plan review, the runner makes a scratch worktree at `origin/main` before your order. It runs the plan-base check and the changed-lint check in it, and writes the results into `inputs/`. `inputs/measurements.md` names the worktree. Read these files first. Run a measurement again only after you change the plan text.
- A command that builds, lints, tests, installs or writes a file is a measurement. It needs a scratch worktree: when you have none, ask for one with the outcome `needs-input`, with its base: main, the issue branch, or the issue branch merged with main. In a conflicting file of a merged scratch worktree, take the side of main, then run the generators again.
- Put each temporary script and config of a measurement in the scratch worktree. A config that loads a lint plugin goes in its root folder: the lint tool reads the path of a plugin from the folder of the config file. Put each other temporary file into the run folder. Do not use the shared system temp folder.
- A measurement needs no commit: the changed-lint check and the other gates read the uncommitted tree.
- Do not link the dependency folder of the main clone into a worktree: the workspace packages then resolve into the main clone, and the checks read the code of the main clone.
- Give a token to no command. A worker session has no token.
- The worktree uses the pinned versions of the toolchain setup file.

<setup>

- `ai-sdlc/repository/setup/toolchain.md`

</setup>
