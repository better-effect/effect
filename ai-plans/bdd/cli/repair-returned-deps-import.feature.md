Feature: repair imports exactly the core type names a written op spec uses as types (T-1388)
  As the repair stage of the migration CLI, which writes the entry lint's `callSpecOf` gives for a `use(...)` argument
  I want the added `import type` to list every core type the new spec text names in a type position (now including
    `ReturnedDeps` of a `recover` with named handlers), and nothing else
  So that the repaired file type-checks: no `Cannot find name 'ReturnedDeps'`, no import of a TypeScript built-in, and
    no type import that clashes with a local value the spec only reads through `typeof`

  Background:
    Given a real project with the workspace core linked, real tsc and the repair loop with the real ports
    And `deliver(t)` is an op with errors `Boom | Missing` and deps `{ db: Db }`, the handler `onBoom` returns an op
      with errors `Other` and deps `{ log: Log }`, the handler `onMissing` returns a plain string, and every
      enclosing op starts without a spec

  @T-1388
  Scenario: a recover with named handlers gets its entries and the `ReturnedDeps` import (valid)
    Given `use(recover(deliver(target), { Boom: onBoom, Missing: onMissing }))` and
      `use(recover(deliver(target), { Boom: onBoom }))`
    When repair runs
    Then the specs name `ReturnedDeps<ReturnType<typeof onBoom>>`
    And the core type imports of the file are exactly `Deps`, `ErrorOf` and `ReturnedDeps`
    And a consumer that pins the first op to errors `Other`, deps `{ db: Db } & { log: Log }` and the second to
      errors `Missing | Other`, deps `{ db: Db } & { log: Log }` type-checks, the exit code is 0 and nothing remains

  @T-1388
  Scenario: TypeScript built-ins the spec uses are never imported (valid)
    Given the repaired file of the first scenario, whose spec uses `Exclude` and `ReturnType`
    Then no import names `Exclude` or `ReturnType`

  @T-1388
  Scenario: a second repair changes nothing (idempotent)
    Given the project the first repair wrote
    When repair runs again
    Then no round runs and the text is the same

  @T-1388
  Scenario: a core type the file already imports is not imported again (valid)
    Given the file already has `import type { ReturnedDeps } from '@better-effect/core'`
    When repair writes the same recover entries
    Then `ReturnedDeps` is imported once, the added import lists only `Deps` and `ErrorOf`, and the exit code is 0

  @T-1388
  Scenario: an inline-arrow handler keeps the fallback and imports no `ReturnedDeps` (invalid)
    Given `use(recover(deliver(target), { Boom: onBoom, Missing: () => 'fallback' }))`
    When repair runs
    Then the spec is `{ errors: Other; deps: Deps<ReturnType<typeof deliver>> }`, the text names no `ReturnedDeps`
    And the core type imports are exactly `Deps`, `use: dep not declared: log` remains and the exit code is 3

  @T-1388
  Scenario: a local value named like a core type, read only through `typeof`, is not imported (exceptional)
    Given the file declares `const Timeout = (_error: Boom) => 'late'` and the site
      `use(recover(deliver(target), { Boom: Timeout }))`
    When repair runs
    Then the spec names `ReturnedDeps<ReturnType<typeof Timeout>>`, no import names `Timeout`
    And there is no "Import declaration conflicts" diagnostic, nothing remains and the exit code is 0
