# Run the preflight

<when>

- You are about to push.

</when>

<do>

- Commit the change with explicit paths first. The PR size gate reads only commits. Push only after every check passes.
- Run the local preflight: the affected projects and the repository gates. This step is an explicit request to run the checks and their tests (`ai-sdlc/responsibilities/work/follow-the-orders-in-your-prompt.md`).
- Run the stub check and the frozen-tests check.
- The exit of the frozen-tests check decides, not its list. It exempts a frozen file that a clean merge of main changed only when your local main holds that merge. When it exits 1 and lists only files that a merge of main changed, fetch main and run it again. When it exits 1 again, follow `ai-sdlc/responsibilities/green/fix-a-merge-conflict.md` for a frozen path. Do not hand off on exit 1 (#1538).
- Fix the code until every check passes.
- When a known flake fails, or a spec fails under load: run that spec file alone (<action>build:test-files-with-node</action>) before you report it.
- When a spec that your change does not touch fails, also alone, do not guess that the cause is the environment. Run the same spec on `origin/main` in a scratch worktree. When it fails there too, do `ai-sdlc/common-knowledge/gates/a-gate-fails-only-in-files-that-match-origin-main.md`. When it passes there, your branch breaks it: fix it. A GREEN run on #372 called 6 failing e2e specs environmental and did not run them on main (14 Dec).
- When you cannot run the preflight, do not hand off. Green CI on the PR is not the local preflight. Release the claim with the reason `blocked` and say what stopped the preflight.

</do>

<do-not>

- Do not push a branch that fails the preflight.
- Do not skip a hook.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/green/commit-and-push.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/preflight.md`
- `ai-sdlc/common-knowledge/gates/gates.md`
- `ai-sdlc/common-knowledge/gates/before-every-push.md`
- `ai-sdlc/common-knowledge/gates/a-gate-fails-only-in-files-that-match-origin-main.md`
- `ai-sdlc/common-knowledge/commands/forbidden-vcs-actions.md`

</knowledge>
