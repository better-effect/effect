# Feature: the full codemod runs `Effect.runSync(importedOp(...))` as an async run (T-1410, router upgrade run 7, test/endpoint.test.ts:83-85)

Background
  Given a project with `src/key.ts` exporting `requireKey = Effect.fn('requireKey')(function* (value) { ... yield* new Refused(...) ... })` and `test/key.test.ts` importing it and calling `Effect.runSync(requireKey(...))` in a synchronous `it` callback (twice inside `expect(() => ...).toThrow(...)`, once as an `expect(...)` subject)

Scenario: the migrated project type-checks and the test passes
  When the real codemod migrates both files (several passes, the hint is read again before each pass), tsc checks the result and node runs the test callbacks
  Then tsc reports nothing, no `effect` import is left, no `Effect.runSync` is left and the three assertions hold (the refusal rejects with its message, the valid key resolves)

Scenario: a second run changes nothing (idempotent)
  Given the files the first run wrote
  When the codemod runs again
  Then every file has the same text

Scenario: a call in a function that cannot become async stays a typed fallback (exceptional)
  Given a getter or a sync exported function that calls `Effect.runSync(requireKey(k))`
  When the codemod runs
  Then that site is reported as a residual `fallbackRunSync` and its text is unchanged

Scenario: a callee that is a plain function after migration is not run (exceptional)
  Given an exported `Effect.fn` that the same file also runs with `Effect.runSync` (migrate-gen then makes it a plain function) and an importer that calls `Effect.runSync(stamp(...))` of it
  Then the hint never lists it (it is not `op(...)` in any pass) and the importer site stays as written
