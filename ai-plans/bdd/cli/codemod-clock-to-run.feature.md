# Feature: the pinned test clock reaches the run of a migrated handler (T-1360)

The clock of a run is a run option (`run(op, deps, { clock })`), never a dependency. In the router the handler
factory (`makeHandler`, module A) builds the runtime and runs ops; the fixture that pins the time (module B) only
calls the factory. Neither file alone knows the other, so the CLI importer scan hints both.

Background:
- Module A exports a function that builds `ManagedRuntime.make(<its layer parameter>)` and runs an op that reads the clock.
- Module B imports it, merges a service layer with a pinned-clock helper and calls it.

Scenario: the migrated handler answers with the pinned time (valid)
- Given modules A and B as above
- When the codemod runs over both and the migrated check calls the handler
- Then the answer holds the pinned time, not the real time
- And before the change the run got no clock and answered with the real time

Scenario: a second run changes nothing (idempotent)
- Given the migrated project
- When the codemod runs again
- Then no file changes

Scenario: a factory that nobody gives a clock keeps its signature (invalid input)
- Given module B has no clock helper
- When the codemod runs
- Then module A has no clock parameter and module B passes none

Scenario: the clock entry leaves the deps map (exceptional)
- Given the migrated module B
- Then it holds no `clock: () => <helper>` entry and passes `{ clock: <helper> }` as the second argument of the factory call

Unit tests are generated from this BDD description.
