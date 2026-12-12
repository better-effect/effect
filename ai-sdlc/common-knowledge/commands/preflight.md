# The preflight commands

- The list of gates is in `ai-sdlc/common-knowledge/gates/gates.md`.
- The stub check: `STUBS=error pnpm nx run tools:no-stubs`.
- The frozen-tests check: `node --conditions=@better-effect/source tools/scripts/check-tests-frozen.ts <RED-SHA> --committed`.
- Without a `RED-SHA`, use `$(git merge-base origin/main HEAD)`.
