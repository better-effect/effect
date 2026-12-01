Feature: migrate-gen finds the statement a failure `yield*` ends (T-1387)
  As the migrate-gen rule, which rewrites a failure `yield*` as `return fail(...)` in an op or `throw ...` in a sync function
  I want one helper that says whether an operand is a failure and which source range the rewrite replaces
  So that the rewrite covers the whole statement when the failure ends it, and falls back when dropping it would change meaning

  Background:
    Given a TypeScript source parsed by typescript-eslint, with parent links, inside `function* g() { ... }`
    And `Effect` is imported from `effect`
    And the scope reads names through the parsed source's declared variables, as the rule does

  @T-1387
  Scenario: failure operands (valid)
    Given `new Boom()`, `Effect.fail(new Boom())` and `fail(new Boom())` with `fail` imported from `effect/Effect`
    When isFailure is asked about each
    Then each is a failure

  @T-1387
  Scenario: operands that are not failures (invalid)
    Given `load()`, `Effect.succeed(1)`, `Effect.failSync(() => new Boom())`, `Effect.fail` called on a local `Effect`, an
      optional call `Effect.fail?.(new Boom())` and a bare name `boom`
    When isFailure is asked about each
    Then none is a failure

  @T-1387
  Scenario: values that are not nodes (exceptional)
    Given undefined, null, a string and a number
    When isFailure is asked about each
    Then none is a failure and nothing throws

  @T-1387
  Scenario: an expression statement, bare or in parentheses (valid)
    Given `yield* new Boom();`, `(yield* new Boom());`, `((yield* Effect.fail(new Boom())));` and `if (a) yield* new Boom();`
    When failureStatementRange is asked about the failure
    Then the range is the whole statement, parentheses included, without its semicolon

  @T-1387
  Scenario: a statement without a semicolon (valid)
    Given `yield* new Boom()` on the last line of the body, with no semicolon
    When failureStatementRange is asked about the failure
    Then the range ends where the statement ends

  @T-1387
  Scenario: the argument of a return (valid)
    Given `return yield* new Boom();` and `return (yield* new Boom());`
    When failureStatementRange is asked about the failure
    Then the range is the `return` statement without its semicolon

  @T-1387
  Scenario: an unread declarator (valid)
    Given `const e = yield* new Boom();` with `e` never read, a destructured `const { a } = yield* new Boom();`, and an
      unread `let e = ...` in a switch case
    When failureStatementRange is asked about the failure
    Then the range is the whole declaration without its semicolon

  @T-1387
  Scenario: a declarator whose name is read (invalid)
    Given `const e = yield* new Boom(); return e;` and `var e = yield* new Boom();` read by a function declaration
    When failureStatementRange is asked about the failure
    Then there is no range

  @T-1387
  Scenario: declarations that cannot be dropped as a whole (invalid)
    Given `const e = yield* new Boom(), f = 2;`, `for (const e = yield* new Boom(); ;) {}` and `if (a) var e = yield* new Boom();`
    When failureStatementRange is asked about the failure
    Then there is no range
    And the scope's references are never asked for, since the shape alone rules the declaration out

  @T-1387
  Scenario: a plain `=` to a name or a destructuring pattern (valid)
    Given `e = yield* new Boom();`, `({ a } = yield* new Boom());` and `[a] = yield* Effect.fail(new Boom());`
    When failureStatementRange is asked about the failure
    Then the range is the whole assignment statement without its semicolon

  @T-1387
  Scenario: assignments that cannot be dropped (invalid)
    Given a member target `obj.e = yield* new Boom();`, a chained `e = f = yield* new Boom();`, a compound
      `e ??= yield* new Boom();`, an assignment inside a call `h(e = yield* new Boom());` and a cast target
      `(e as Boom) = yield* new Boom();`
    When failureStatementRange is asked about the failure
    Then there is no range

  @T-1387
  Scenario: failures in other positions or other yields (invalid)
    Given `h(yield* new Boom());`, `const x = 1 + (yield* new Boom());`, `yield* new Boom(), h();` and
      `(yield* new Boom()) as never;`
    When failureStatementRange is asked about the failure
    Then there is no range
    Given `yield* load();`, whose operand is no failure
    Then there is no range either

  @T-1387
  Scenario: another yield in the statement (exceptional)
    Given `const e = yield* new Boom(yield* a);`, where the other yield sits inside the failure operand
    When failureStatementRange is asked about the outer failure
    Then the range is the whole declaration
    Given `const { a = yield* b } = yield* new Boom();` and `({ a = yield* b } = yield* new Boom());`
    When failureStatementRange is asked about the failure
    Then there is no range, because the other yield sits in the pattern

  @T-1387
  Scenario: hand-made and unusual nodes (exceptional)
    Given a `yield` with no argument, and a failure `yield*` record with no parent
    When failureStatementRange is asked about it
    Then there is no range and nothing throws
    Given a host that gives `start` and `end` instead of `range`
    When failureStatementRange is asked about an expression statement failure
    Then the range is read from `start` and `end`

Unit tests are generated from this BDD description.
