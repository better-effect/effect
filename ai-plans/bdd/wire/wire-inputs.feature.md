# Feature: wire/wire-inputs (packages/wire, src/wire.ts)

@wire @EA-11 @PC-050 @DL-102
Feature: wire/wire-inputs
  As an author of a factory map
  I want a bad map refused by the compiler where its wiring is used, naming the bad keys
  So that a missing or mistyped dep never reaches a run

  Background: how it is checked
    Given the consumer files accepted.ts, refused.ts, unions.ts, inferred.ts, indexed.ts and errors.ts, that import the public entry of the package
    And each is compiled by `tsc` with the strict flags of the repository, from a scratch folder inside the package's `node_modules`, which repository-wide scans such as the formatter skip
    And every refused use stands on its own line of refused.ts, ending in the marker comment `// refuse:<id>`
    And a diagnostic that names `WireInputError<…>` is accepted only when the key argument holds exactly the keys the scenario names, and no other
    And `Db` is an object with a `query(sql)` method that returns a number

  Scenario: a sound map and its exported check types compile clean
    Given accepted.ts wires `db` and a `users` factory that declares it reads `db`, and runs the wiring
    And it wires a returned op that needs `clock` together with a `clock` factory, and runs the wiring
    And it types a whole map with `satisfies Factories<AppDeps>`, where `users` reads `db` with no annotation of its own
    And it checks that `WireInputError<'users'>` has exactly one key, the sentence "wire: these factories read a missing dep, a dep of the wrong type, or the reserved key 'background'", holding `'users'`
    And it checks that `InputOf` of a factory reading `{ db: Db }` is `{ db: Db }`, and that `BadInputs` of a map holding only that factory under `users` is `'users'`
    And it names `FactoryRecord` and `WireResult` in an exported type
    When it is compiled
    Then it has no diagnostics

  Scenario: a factory that reads a missing dep is refused where the wiring is used
    Given refused.ts wires a `users` factory that reads `db`, with no `db` key
    When it is compiled
    Then the `wire` call line has no diagnostic
    And the line that reads `.deps` of that result has exactly one TS2339 naming `WireInputError<"users">`

  Scenario: a factory that reads a dep of the wrong type is refused
    Given refused.ts wires `db` as a number and a `users` factory that reads `db` as a `Db`
    When it is compiled
    Then the line that reads `.deps` has exactly one TS2339 naming `WireInputError<"users">`

  Scenario: the reserved key background is refused
    Given refused.ts wires a factory under the key `background`
    When it is compiled
    Then the line that reads `.deps` has exactly one TS2339 naming `WireInputError<"background">`

  Scenario: every bad key is named
    Given refused.ts wires `users` and `orders` factories that both read `db`, with no `db` key
    When it is compiled
    Then the line that reads `.deps` has exactly one TS2339 naming `WireInputError` whose key argument is `"users"` and `"orders"`, in either order

  Scenario: a returned op that needs a missing dep is refused where the wiring is used
    Given refused.ts wires a `client` factory that returns an op needing `clock`, with no `clock` key
    When it is compiled
    Then the `wire` call line has no diagnostic
    And the line that reads `.deps` has exactly one TS2339 naming `WireInputError<"client">`

  Scenario: the retired helper names are not exported
    Given refused.ts imports the types `AnyFactory` and `CheckedFactories` and uses both in an exported type
    When it is compiled
    Then each of the two import lines has exactly one diagnostic, TS2305 or TS2724, naming that type

  Scenario: only the marked uses are refused, every diagnostic is in the refused file, and the compiler ran
    When both files are compiled
    Then `tsc` exits with 0 for accepted.ts and with a non-zero number for refused.ts, with an empty error stream both times
    And accepted.ts has no diagnostic
    And every diagnostic of the refused compile is in refused.ts, on a marked line
    And neither compile prints an error without a file location or any other unrecognised line

  Scenario: [regression] an unannotated dependency read is refused on the read
    Given refused.ts wires `db` and a `users` factory that reads `deps.db`, with no annotation on `deps` and no contextual map type
    When it is compiled
    Then the read line has exactly one diagnostic, in refused.ts, TS2339 saying that property `db` does not exist on type `never`
    And the `wire` call line has no diagnostic

  Scenario: [regression] a map typed with satisfies Factories<D> wires and runs
    Given a `db` factory that returns one object and a `users` factory that reads it, typed with `satisfies Factories<AppDeps>`
    When the wiring is run
    Then the result is ok, `db` is that same object and `users` is 1

  Scenario: a union of factory maps with a missing dep is refused where the wiring is used
    Given refused.ts wires a map typed as either a map whose `users` factory reads `db`, with no `db` key, or a sound map
    When it is compiled
    Then the `wire` call line has no diagnostic
    And the line that reads `.deps` has exactly one TS2339 naming `WireInputError<"users">`

  Scenario: a union of factory maps with the reserved key is refused where the wiring is used
    Given refused.ts wires a map typed as either a map with the key `background` or a sound map
    When it is compiled
    Then the `wire` call line has no diagnostic
    And the line that reads `.deps` has exactly one TS2339 naming `WireInputError<"background">`

  Scenario: a factory typed as a union is refused when one of its signatures reads a missing dep
    Given refused.ts wires `db` and a `users` factory typed as either a factory that reads `db` or one that reads `clock`, with no `clock` key
    When it is compiled
    Then the `wire` call line has no diagnostic
    And the line that reads `.deps` has exactly one TS2339 naming `WireInputError<"users">`

  Scenario: a factory that may return an op needing a missing dep is refused where the wiring is used
    Given refused.ts wires a `client` factory typed as either returning a number or returning an op that needs `clock`, with no `clock` key
    When it is compiled
    Then the `wire` call line has no diagnostic
    And the line that reads `.deps` has exactly one TS2339 naming `WireInputError<"client">`

  Scenario: [regression] unions that every branch satisfies compile clean
    Given unions.ts wires `db`, `clock` and a `users` factory typed as either of the two reading factories, and runs the wiring
    And it wires a map typed as either of two sound maps, and runs the wiring
    When it is compiled
    Then it has no diagnostics

  Scenario: an inferred union of sound maps compiles clean
    Given inferred.ts wires the result of a conditional expression between a map with `ping` and a map with `pong`, held in a constant and written inline, and runs both wirings
    When it is compiled
    Then it has no diagnostics

  Scenario: an inferred union of maps names only the key with a missing dep
    Given refused.ts wires a conditional expression between a map whose `users` factory reads `db`, with no `db` key, and a map with `ping`
    When it is compiled
    Then the `wire` call line has no diagnostic
    And the line that reads `.deps` has exactly one TS2339 naming `WireInputError<"users">`

  Scenario: the reserved key background is refused behind a string index signature
    Given refused.ts wires a map typed as a string-indexed record of factories that also requires the key `background`
    When it is compiled
    Then the `wire` call line has no diagnostic
    And the line that reads `.deps` has exactly one TS2339 naming `WireInputError<"background">`

  Scenario: [regression] a bare string-indexed map compiles clean
    Given indexed.ts wires a map typed as a string-indexed record of factories, and runs the wiring
    When it is compiled
    Then it has no diagnostics

  Scenario: the wiring of a union of maps keeps the typed failure of a key that only one map holds
    Given errors.ts wires a map typed as either a map whose `remote` factory returns an op that fails with `'unavailable'`, or a map with `local`
    And it checks that the error type of the `.deps` op is exactly `'unavailable'`
    When it is compiled
    Then it has no diagnostics
