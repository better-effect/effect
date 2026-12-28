# GREEN never edits frozen paths

GREEN never edits a frozen path: `test/`, `fixtures/`, `__snapshots__/`, `*.spec.ts`, `*.feature.md`, and each other frozen path that `ai-sdlc/repository/knowledge/scope.md` lists. Code review fails the PR when a frozen path differs from the RED commit. A wrong test is a `DISPUTE` ("dispute a frozen test"), never an edit.
