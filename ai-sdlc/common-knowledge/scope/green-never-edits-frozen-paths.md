# GREEN never edits frozen paths

GREEN never edits a frozen path: `test/`, `fixtures/`, `__snapshots__/`, `*.spec.ts`, `*.feature.md`, `tools/lint-fixtures/`. Code review fails the PR when a frozen path differs from the RED commit. A wrong test is a `DISPUTE` ("dispute a frozen test"), never an edit.
