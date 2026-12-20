# Runner: gates

Package: `ze-factory/domain/gates`. It does the checks that run before a push.

## The build cache of a clone

All worktrees of one clone share one build cache, `<main repo>/.nx/cache`. The build tool keys an entry on the input files, so a hit in a second worktree means the same inputs already passed. One agent tool sets the cache directory by itself. In any other tool, set it by hand before the first command of the build tool, `build:build-lint-plugin` included:

- `build:set-cache-directory`

Claude Code sets it through the `SessionStart` hook in `.claude/settings.json`. Codex, Gemini and a plain shell do not. The runner sets it for each session, each gate and each prepare step.

## The test-scope check: the base

- When it exits 1, run the check from the main checkout on `origin/main` (`vcs:stand-on-main`): the check only reads files, so it needs no worktree. Give it the same RED commit.
