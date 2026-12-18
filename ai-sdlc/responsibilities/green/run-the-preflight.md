# Run the preflight

<when>

- You are about to push.

</when>

<do>

- Commit the change with explicit paths first. The PR size gate reads only commits. Ask for the push only after every check passes.
- Run the local preflight: the affected projects and the repository gates. This step is an explicit request to run the checks and their tests (`ai-sdlc/responsibilities/work/follow-the-orders-in-your-prompt.md`).
- Run the stub check.
- Fix the code until every check passes.
- When a known flake fails, or a spec fails under load: run that spec file alone (<action>build:test-files-with-node</action>) before you report it.
- When a spec that your change does not touch fails, also alone, do not guess that the cause is the environment. Run the same spec on `origin/main` in a scratch worktree: ask for one with the outcome `needs-input` and the request `scratch-worktree` with the base `origin/main`. When it fails there too, do `ai-sdlc/common-knowledge/gates/a-gate-fails-only-in-files-that-match-origin-main.md`. When it passes there, your branch breaks it: fix it.
- When you cannot run the preflight, do not hand off. Green CI on the PR is not the local preflight. The outcome is `blocked` with the reason `blocked`. Say in the summary what stopped the preflight.

</do>

<do-not>

- Do not ask for the push of a branch that fails the preflight.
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
