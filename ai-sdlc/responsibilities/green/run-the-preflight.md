# Run the preflight

<when>

- You are about to push.

</when>

<do>

- Commit the change with explicit paths first. The PR size gate reads only commits. Push only after every check passes.
- Run the local preflight: the affected projects and the repository gates.
- Run the stub check and the frozen-tests check.
- Fix the code until every check passes.
- When a known flake fails, or a spec fails under load: run that spec file alone (<action>build:test-files-with-node</action>) before you report it.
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
