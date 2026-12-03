Feature: @better-effect/no-throw-in-op (folds no-throw-failure)
  As an author of ops
  I want every `throw` inside an op body reported, with the right replacement
  So that an expected failure is returned with `fail` and a deliberate defect is written `unreachable()`

  Governing rules: DL-122, DV-03, QG-10 G1; catalogue row 6 (error, syntax-subset, suggestion, preset recommended and up).
  Judged: every `throw` statement that belongs to the body function of an `op()(...)` call imported from `@better-effect/core` (direct, or inside blocks, `if`, `switch`, loops, `try`, `catch`, `finally`). Not judged: a throw in a nested function (callback, method), in an `airlock(...)` callback (its `classify` decides), outside any op body, and the rethrow of the parameter of the `catch` that encloses it.
  Report: message id `throwInOp`, data `{ name }` = the class of `throw new X(...)`, else the text `value`; reported on the `throw` statement.
  Suggestions: `returnFail` for a Tagged class (same-file `Tagged(...)` heritage, or a module listed in option `taggedModules`): `return fail(new X(...))`, adding `fail` to the context parameter as before. `callUnreachable` for `throw new Error()` and `throw new Error(message)` (at most one argument, the class `Error` itself): `return unreachable(message);`, adding `unreachable` to the existing named import of `@better-effect/core`; none when there is no such import. No autofix.
  Declaring (DL-119): for a same-file NamedError class the one suggestion is `returnFailAndDeclare` instead of `returnFail` when the class can be added to the `errors` of the op spec without a doubt. It rewrites the throw as `returnFail` does and declares the class: no type argument on the builder gets `<{ errors: X }>`; a spec type literal without `errors` gets ` errors: X;` after its `{`; an existing `errors` type gets ` | X` right after it, in parentheses only when it is a conditional, function or constructor type. All of this must hold, otherwise `returnFail` is offered and the spec is not touched:
  (1) the class is declared in the same file and has no type parameters;
  (2) the thrown name, looked up from the `throw` and from the builder, is that top-level class declaration and nothing nearer;
  (3) the builder has no type argument, or exactly one that is a type literal;
  (4) every member of that literal is a plain property with an identifier or string key;
  (5) its `errors` member is missing, or is required and does not name the class among the type itself or its union members, through parentheses;
  (6) the builder is the `op` imported from `@better-effect/core`;
  (7) the first parameter of the body, if any, has no type annotation;
  (8) the failure access binds at the throw: its root name is the body's own parameter there, or, when `fail` is added to the parameters, nothing inside the body;
  (9) when `fail` is added to the parameters, the new parameter captures no reference that the body already makes to a `fail` from outside it.
  Old name: `no-throw-failure` is not registered (owner decision Q23: no aliases before v1).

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

  @DL-122 @Q23 @fix:none
  Scenario: exceptional: the old name is not registered
    Given `plugin.rules`
    Then it has no `no-throw-failure`
    And a config naming `@better-effect/no-throw-failure` finds no rule

  @DL-119 @fix:suggest
  Scenario: an op without a spec gets one
    Given `op('find')` without a type argument, whose body throws `new NotFound({ id })`
    Then the only suggestion is `returnFailAndDeclare`
    And its output declares `op<{ errors: NotFound }>('find')` and returns `fail(new NotFound({ id }))`

  @DL-119 @fix:suggest
  Scenario: a spec without an errors member gets one
    Given `op<{ deps: { db: Db } }>('find')`
    Then `returnFailAndDeclare` writes `op<{ errors: NotFound; deps: { db: Db } }>('find')`

  @DL-119 @fix:suggest
  Scenario: the class joins an errors union, also behind an inferred context parameter
    Given `op<{ errors: Gone | Lost }>('find')` and a body `(ctx)` of `op<{ errors: Gone }>('l')`
    Then `returnFailAndDeclare` writes `errors: Gone | Lost | NotFound`, without parentheses
    And the second writes `errors: Gone | NotFound` and `return ctx.fail(new NotFound({ id }))`

  @DL-119 @fix:suggest
  Scenario: a mention of the class is not a declaration
    Given `errors: Gone` followed by a block comment that names NotFound, and `errors: Wrapper<NotFound>`
    Then each offers `returnFailAndDeclare`
    And writes `errors: Gone | NotFound` before the kept comment, and `errors: Wrapper<NotFound> | NotFound`

  @DL-119 @fix:suggest
  Scenario: a quoted errors key is extended, not doubled
    Given `op<{ 'errors': Gone }>('find')`
    Then `returnFailAndDeclare` writes `op<{ 'errors': Gone | NotFound }>('find')`

  @DL-119 @fix:none @regression
  Scenario: a declared class is not declared twice
    Given `errors: Gone | NotFound` and `errors: (Gone | NotFound)`
    Then each offers only `returnFail` and the spec text stays

  @DL-119 @fix:none @regression
  Scenario Outline: a spec shape that cannot be edited safely keeps returnFail
    Given <shape>
    Then only `returnFail` is offered and the spec text stays

    Examples:
      | shape |
      | a named spec type, and an intersection |
      | an optional `errors?:` member, and a computed `['errors']` key |
      | an index signature, and a method signature |
      | a body whose context parameter has a type annotation, named or destructured |
      | a failure access that a local of the body shadows at the throw |

  @DL-119 @fix:none @regression
  Scenario Outline: a name that cannot be declared safely keeps returnFail
    Given <name>
    Then only `returnFail` is offered and the spec text stays

    Examples:
      | name |
      | a generic class, and a class of a module listed in `taggedModules` |
      | the class name bound by an enclosing parameter, and a class declared in the body |
      | the class name bound by an enclosing type parameter |
      | an `op` that is a parameter, not the core builder |

  @DL-119 @fix:none @regression
  Scenario: a fail parameter that would capture a reference of the body is not declared
    Given a body that would get a `fail` parameter and already calls a `fail` from outside it, directly, beside other destructured members, from a nested function, or a global one
    Then only `returnFail` is offered and the spec text stays

  @DL-119 @fix:suggest
  Scenario: an outside fail that the body never reads does not block the declaration
    Given an enclosing `fail` used outside the body only, and a body with a property named `fail` and a nested function with its own `fail`
    Then each offers `returnFailAndDeclare`

  @DL-122
  Scenario: the catalogue and registry
    Then the registry has `no-throw-in-op` (row id, `renamedFrom: 'no-throw-failure'`)
    And the row keeps severity error, needs syntax-subset, fix suggestion, letter R, and its messages are `throwInOp`, `returnFail`, `returnFailAndDeclare`, `callUnreachable` in the form "what is wrong. Fix: how"
