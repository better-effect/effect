Feature: repair reads a generic core combinator in `use(...)` through its operands (T-1371)
  As the migration CLI whose repair stage widens op specs from tsc diagnostics
  I want `use(all(...))`, `use(recover(...))`, `use(provide(...))` and the other generic core combinators to add the
    entry the lint rules would write for them (the operand query of `callSpecOf`), or no entry at all
  So that repair never writes `ErrorOf`/`Deps<ReturnType<typeof <generic combinator>>>`, an entry that declares
    nothing and hides the real diagnostic

  Background:
    Given a real project with the workspace core linked, real tsc and the repair loop with the real ports
    And `deliver(t)` is an op with errors `Boom` and deps `{ db: Db }`, `audit(t)` one with errors `Boom` and deps
      `{ db: Db; log: Log }`, and every enclosing op starts without a spec

  @T-1371
  Scenario: a mapped `all` gets the query of the mapped op (valid)
    Given `use(all(targets.map((target) => deliver(target)), { concurrency: 'unbounded' }))`
    When repair runs
    Then the spec says `errors: ErrorOf<Op<unknown, ErrorOf<ReturnType<typeof deliver>>, Deps<ReturnType<typeof deliver>>>>`
      and `deps: Deps<Op<unknown, ErrorOf<ReturnType<typeof deliver>>, Deps<ReturnType<typeof deliver>>>>`
    And a consumer that pins the op to errors `Boom` and deps `{ db: Db }` type-checks

  @T-1371
  Scenario: `recover` gets the deps of the recovered op (valid)
    Given `use(recover(deliver(target), { Boom: () => 'fallback' }))`
    When repair runs
    Then the spec says `deps: Deps<ReturnType<typeof deliver>>` and the consumer pins errors `never`, deps `{ db: Db }`

  @T-1371
  Scenario: `provide` with an object literal gets the remaining deps (valid)
    Given `use(provide(audit(target), { db }))`
    When repair runs
    Then the spec names `Omit<Deps<ReturnType<typeof audit>>, 'db'>` and the consumer pins errors `Boom`, deps `{ log: Log }`

  @T-1371
  Scenario: the valid project ends clean with the needed type imports (valid)
    When repair runs over the three sites above
    Then the exit code is 0, nothing remains, the text names no `typeof all`, `typeof recover` or `typeof provide`
    And the type names the entries use (`Deps`, `ErrorOf`, `Op`) are imported from core

  @T-1371
  Scenario: a second repair changes nothing (idempotent)
    Given the project the first repair wrote
    When repair runs again
    Then no round runs and the text is the same

  @T-1371
  Scenario: `provide` with deps the syntax cannot list adds no deps entry (invalid)
    Given `use(provide(audit(target), makeDb()))`
    When repair runs
    Then the spec gets the tag `Boom` from the error diagnostic, no `typeof provide`
    And `use: dep not declared: log` remains visible

  @T-1371
  Scenario: a combinator whose result the syntax cannot state adds no deps entry (invalid)
    Given `use(mapError(deliver(target), () => new Bang()))`
    When repair runs
    Then the spec gets the tag `Bang` from the error diagnostic, no `typeof mapError`
    And `use: dep not declared: db` remains visible, the exit code is 3

  @T-1371
  Scenario: a mapped op read from the callback's own parameter is not named at the spec (exceptional)
    Given `use(all(clients.map((client) => client.load())))` where `clients` is a parameter of the outer function
    When repair runs
    Then the text has no `typeof client`, the spec gets the tag `Boom` and `use: dep not declared: db` remains

  @T-1371
  Scenario: a user function named `all` is an ordinary call (exceptional)
    Given the file declares its own `all` and the site is `use(all(targets))`
    When repair runs
    Then the spec names `ErrorOf<ReturnType<typeof all>>` and `Deps<ReturnType<typeof all>>` and the exit code is 0

  @T-1371
  Scenario: an aliased core import is still the core combinator (exceptional)
    Given `recover` imported as `rescue` and the site `use(rescue(deliver(target), { Boom: () => 'fallback' }))`
    When repair runs
    Then the spec says `deps: Deps<ReturnType<typeof deliver>>` and has no `typeof rescue`
