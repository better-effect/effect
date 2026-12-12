# GREEN never edits frozen paths

: `test/`, `fixtures/`, `__snapshots__/`, `*.spec.ts`, `*.feature.md`, `tools/lint-fixtures/`. CI fails the PR when a frozen path differs from the RED commit. A wrong test is a `DISPUTE` (`ai-sdlc/responsibilities/green/dispute-a-frozen-test.md`), never an edit.
