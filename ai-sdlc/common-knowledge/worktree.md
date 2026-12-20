# Worktree

- Never work in the main checkout.
- Work only in the worktree or the scratch worktree that your work order names.
- Read the process files (`AGENTS.md`, `ai-sdlc/`) in the main clone on main, not in your worktree. An old branch can lack them or hold an old copy.
- Run each command that writes files in your worktree, never in the main clone. When it happened, remove only the files that your command wrote, and check that they are gone.
- Commit with the hooks and with explicit paths. A commit without the hooks is forbidden, also a commit that you never push.
- A plan, a plan review, a decision and a merge run start with no worktree. A script that only reads files is a read of the code: run it in the main clone.
- A command that builds, lints, tests, installs or writes a file is a measurement. It needs a scratch worktree. A new scratch worktree costs about 10 minutes of install and build, so ask for one only when you need it. When you have none, ask for one with the outcome `needs-input`, with its base: main, the issue branch, or the issue branch merged with main. In a conflicting file of a merged scratch worktree, take the side of main, then run the generators again.
- Put each temporary script and config of a measurement in the scratch worktree. A config that loads a lint plugin goes in its root folder: the lint tool reads the path of a plugin from the folder of the config file. Put each other temporary file into the run folder. Do not use the shared system temp folder.
- A measurement needs no commit: the changed-lint check and the other gates read the uncommitted tree.
- Do not link the dependency folder of the main clone into a worktree: the workspace packages then resolve into the main clone, and the checks read the code of the main clone.
- The worktree uses the pinned versions of the toolchain setup file.

<setup>

- `ai-sdlc/repository/setup/toolchain.md`

</setup>
