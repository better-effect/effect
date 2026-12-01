Feature: @better-effect/no-throw-in-op (folds no-throw-failure)
  As an author of ops
  I want every `throw` inside an op body reported, with the right replacement
  So that an expected failure is returned with `fail` and a deliberate defect is written `unreachable()`

  Governing rules: DL-122, DV-03, QG-10 G1; catalogue row 6 (error, syntax-subset, suggestion, preset recommended and up).
  Judged: every `throw` statement that belongs to the body function of an `op()(...)` call imported from `@better-effect/core` (direct, or inside blocks, `if`, `switch`, loops, `try`, `catch`, `finally`). Not judged: a throw in a nested function (callback, method), in an `airlock(...)` callback (its `classify` decides), outside any op body, and the rethrow of the parameter of the `catch` that encloses it.
  Report: message id `throwInOp`, data `{ name }` = the class of `throw new X(...)`, else the text `value`; reported on the `throw` statement.
  Suggestions: `returnFail` for a Tagged class (same-file `Tagged(...)` heritage, or a module listed in option `taggedModules`): `return fail(new X(...))`, adding `fail` to the context parameter as before. `callUnreachable` for `throw new Error()` and `throw new Error(message)` (at most one argument, the class `Error` itself): `return unreachable(message);`, adding `unreachable` to the existing named import of `@better-effect/core`; none when there is no such import. No autofix.
  Old name: the rule `no-throw-failure` stays registered for one release; it judges the same way and adds one `renamedRule` report at 1:1 of the file ("old name; use `no-throw-in-op`").

  Background:
    Given the rule `no-throw-in-op` is enabled at severity error
    And the file under lint is `src/sample.ts`
    And `op`, `Tagged`, `fail` and `unreachable` come from `@better-effect/core` unless a scenario says otherwise

  @DL-122 @fix:suggest
  Scenario: a thrown Tagged class is reported with `returnFail`
    Given `throw new NotFound({ id })` inside an op body, NotFound declared with `Tagged('NotFound')`
    Then it reports `throwInOp` with name `NotFound` and offers `returnFail`

  @DL-122 @fix:suggest
  Scenario: a class extending a Tagged class of the file, a class from a listed module, a catch block, and the three context shapes behave as before
    Given the sources of the earlier rule (subclass, `taggedModules`, throw inside `catch`, `({ use })`, no parameter, `ctx`)
    Then each reports `throwInOp` and offers `returnFail` with the earlier output

  @DL-122 @DV-03 @fix:suggest
  Scenario: `throw new Error('text')` is reported and offers `callUnreachable`
    Given an op body `throw new Error('cannot happen');` and `unreachable` already imported
    Then it reports `throwInOp` with name `Error`
    And `callUnreachable` gives `return unreachable('cannot happen');`

  @DL-122 @fix:suggest
  Scenario: the suggestion adds `unreachable` to the core import
    Given the same body and `import { op } from '@better-effect/core'`
    Then `callUnreachable` also rewrites the import to `import { op, unreachable } from '@better-effect/core'`

  @DL-122 @fix:suggest
  Scenario: `throw new Error()` with no text gives `return unreachable();`
    Then `callUnreachable` writes `return unreachable();`

  @DL-122 @fix:none
  Scenario: `new Error` with a second argument offers no `callUnreachable`
    Given `throw new Error('x', { cause })`
    Then it reports `throwInOp` and offers no suggestion (unreachable takes only a message)

  @DL-122 @fix:none
  Scenario: a thrown non-Tagged class is reported without a suggestion
    Given `class Programmer extends Error {}` and `throw new Programmer('bug')`
    Then it reports `throwInOp` with name `Programmer` and no suggestion

  @DL-122 @fix:none
  Scenario: a throw of a value that is not a `new` expression is reported
    Given `throw makeError()` in an op body, outside any catch
    Then it reports `throwInOp` with name `value` and no suggestion

  @DL-122 @fix:none
  Scenario: valid, the rethrow of the enclosing catch parameter
    Given `try { await risky(); } catch (e) { throw e; }` in an op body
    Then nothing is reported

  @DL-122 @fix:none
  Scenario: `throw e` of a name that is not the enclosing catch parameter is reported
    Given a `catch (e)` whose body throws a different identifier `other`
    Then it reports `throwInOp` with name `value`

  @DL-122 @fix:none
  Scenario: valid, throws outside the op body
    Given a plain function that throws, a throw in a nested callback of an op, and a throw in an `airlock` callback
    Then nothing is reported

  @DL-122 @fix:none
  Scenario: valid, the outputs of the suggestions
    Given `return fail(new X())`, `return ctx.fail(new X())` and `return unreachable('x')`
    Then nothing is reported (idempotent second pass)

  @DL-122 @fix:none
  Scenario: the old name is a deprecated alias
    Given the rule registered as `no-throw-failure` and a file with one thrown Tagged class in an op body
    Then it reports `renamedRule` at 1:1 and `throwInOp` for the throw
    And a file with no throw still gets the one `renamedRule` report

  @DL-122
  Scenario: the catalogue and registry
    Then the registry has `no-throw-in-op` (row id, `renamedFrom: 'no-throw-failure'`) and the alias `no-throw-failure`
    And the row keeps severity error, needs syntax-subset, fix suggestion, letter R, and its messages are `throwInOp`, `returnFail`, `callUnreachable`, `renamedRule` in the form "what is wrong. Fix: how"
