# Expected checks

on a PR head: `CI` (the pull-request workflow) and `frozen-tests` (#795). The code reviewer also runs `node --conditions=@better-effect/source tools/scripts/check-tests-frozen.ts <frozen base> --committed` itself. The frozen base is the `RED-SHA`, or `$(git merge-base origin/main HEAD)` for a PR without one (`ai-sdlc/responsibilities/green/open-the-pr-without-tests.md`).
