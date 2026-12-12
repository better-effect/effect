# Run the preflight

## When

- You are about to push.

## Do

- Run the local preflight: the affected projects and the repository gates.
- Run the stub check and the frozen-tests check.
- Fix the code until every check passes.
- When a known flake fails: run it again alone before you report it.

## Do not

- Do not push a branch that fails the preflight.
- Do not skip a hook.

## Then

- Next: `ai-sdlc/responsibilities/green/commit-and-push.md`.

## Knowledge

- `ai-sdlc/common-knowledge/commands/preflight.md`
- `ai-sdlc/common-knowledge/gates/gates.md`
- `ai-sdlc/common-knowledge/gates/before-every-push.md`
- `ai-sdlc/common-knowledge/gates/a-gate-fails-only-in-files-that-match-origin-main.md`
- `ai-sdlc/common-knowledge/commands/forbidden-git.md`
