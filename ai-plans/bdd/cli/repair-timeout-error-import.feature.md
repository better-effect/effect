Feature: cli/repair-timeout-error-import
  As the repair stage of the migration CLI
  I want the op spec it writes for `timeout(...)` to name `TimeoutError` and import it from core
  So that a repaired file type-checks against the core that only exports `TimeoutError`

  Governing rules: DL-114 (`Timeout` becomes `TimeoutError { ms }`), T-1388 (repair imports exactly the core types a
  written spec names).

  Background:
    Given a real project with the workspace core linked, real tsc and the repair loop with the real ports
    And `inner(t)` is an op with errors `Boom` and deps `{ db: Db }`
    And an enclosing op without a spec wraps `use(timeout(inner(target), 100))`

  Scenario: the written spec names TimeoutError and imports it (valid)
    When repair runs
    Then the written spec names `TimeoutError` and no bare `Timeout`
    And the core type imports of the file are exactly `Deps`, `ErrorOf` and `TimeoutError`
    And nothing remains and the exit code is 0

  Scenario: a second repair changes nothing (idempotent)
    Given the project the first repair wrote
    When repair runs again
    Then no round runs and the text is the same
