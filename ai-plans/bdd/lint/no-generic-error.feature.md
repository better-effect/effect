@lint @catalogue:39 @DL-122 @QG-10-G1
Feature: @better-effect/no-generic-error
  As an author of application code
  I want every bare `Error` that non-test code builds reported
  So that each error we create has a name to recover by and typed fields

  Governing rules: DL-122; lint plan §3.2 row 39; catalogue error, syntax, fix `none` (owner decision Q36: no fix; the `check --fix` AI step names the class), letter `flag` (in no preset) until #611.
  Judged: `new Error(...)` and `Error(...)` where `Error` is the global binding, anywhere in a file that is not a test, op bodies included. A declaration that only names a type (a type alias or an interface called `Error`) leaves that binding global. The global binding is found also where its reference sits outside the innermost scope of the node, as in a `switch` discriminant or a decorator.
  Not judged: a `NamedError` subclass, declared in the file or imported; platform error types such as `TypeError`, `AggregateError`, `RangeError` and `DOMException`; a local value named `Error` (a class of the file, an import, a parameter, a variable); test files; and uses of `Error` that build nothing (`instanceof`, a type annotation, a static member call, `extends`).
  Together with `no-throw-in-op`: this rule has no exemption for op bodies. A `throw new Error(...)` directly in an op body gets one report from each rule, on different nodes, and either fix clears both.
  Report: message id `genericError`, no data, on the `new` or call expression. No fix and no suggestion.

  Background:
    Given the rule `no-generic-error` is enabled at severity error
    And the file under lint is `src/sample.ts` unless a scenario names another
    And `op`, `fail`, `unreachable` and `NamedError` come from `@better-effect/core`

  @DL-122 @fix:none
  Scenario: a bare Error handed to `fail` in an op body is reported
    Given `return fail(new Error('x'))` inside an `op()(...)` body
    Then it reports one `genericError` on the `new Error('x')` expression

  @DL-122 @fix:none
  Scenario: a bare Error thrown by a plain function is reported
    Given `throw new Error('x')` in an exported function that is not an op body
    Then it reports one `genericError` on the `new Error('x')` expression

  @DL-122 @fix:none
  Scenario: `Error` called without `new` is reported
    Given `Promise.reject(Error('x'))`
    Then it reports one `genericError` on the call `Error('x')`

  @DL-122 @fix:none
  Scenario: a throw in a callback nested in an op body is reported
    Given `items.map(() => { throw new Error('x') })` inside an op body
    Then it reports one `genericError` on the `new Error('x')` expression

  @DL-122 @Q86 @fix:none
  Scenario: [regression] a bare Error in a switch discriminant is reported
    Given `switch (new Error('x').message) { default: break; }` inside an exported function
    Then it reports one `genericError` on the `new Error('x')` expression

  @DL-122 @Q86 @fix:none
  Scenario: [regression] a bare Error in a class decorator is reported
    Given `declare const dec: (value: unknown) => (...args: unknown[]) => void;`
    And `@dec(new Error('x'))` on an exported class
    Then it reports one `genericError` on the `new Error('x')` expression

  @DL-122 @Q86 @fix:none
  Scenario: [regression] a bare Error in a parameter decorator is reported
    Given the same `dec`
    And an exported class with the method `run(@dec(new Error('x')) p: string) { return p; }`
    Then it reports one `genericError` on the `new Error('x')` expression

  @DL-122 @fix:none
  Scenario: a bare Error thrown directly in an op body is reported when the rule runs alone
    Given line 1 `import { op } from '@better-effect/core';`
    And line 2 `export const check = op()(async () => { throw new Error('x'); });`
    When `no-generic-error` runs alone
    Then it reports one `genericError` on `new Error('x')`

  @DL-122 @fix:none
  Scenario: with `no-throw-in-op` on, the same throw gets one report from each rule
    Given the same two lines
    When ESLint runs `no-generic-error` and `no-throw-in-op` together
    Then there are exactly two messages and none of them is fatal
    And `no-throw-in-op` reports `throwInOp` on the `throw`, at line 2, column 41
    And `no-generic-error` reports `genericError` on `new Error('x')`, at line 2, column 47

  @DL-122 @fix:none
  Scenario: valid, the `unreachable` form of that throw
    Given `return unreachable('x');` inside an op body, as the `callUnreachable` suggestion of `no-throw-in-op` writes it
    Then nothing is reported

  @DL-122 @fix:none
  Scenario: valid, a NamedError subclass declared in the file or imported
    Given `class NotFound extends NamedError('NotFound') {}` in the file, or `import { NotFound } from './errors.ts'`
    And `fail(new NotFound({ id }))` and `throw new NotFound({ id })`
    Then nothing is reported

  @DL-122 @fix:none
  Scenario: valid, the platform error types
    Given `new TypeError('x')`, `new AggregateError([], 'x')`, `new RangeError('x')` and `new DOMException('x', 'AbortError')`
    Then nothing is reported

  @DL-122 @fix:none
  Scenario: valid, a local binding named Error
    Given `new Error('x')` where `Error` is a class declared in the file, an imported `Error`, or a parameter `Error`
    Then nothing is reported

  @DL-122 @Q86 @fix:none
  Scenario: [regression] valid, a local Error in a switch discriminant and in decorators
    Given a file that declares its own `class Error`
    And builds it with `new Error()` in a `switch` discriminant, a class decorator and a parameter decorator
    Then nothing is reported

  @DL-122 @PC-045 @fix:none
  Scenario: a type alias named Error does not hide the global
    Given line 1 `type Error = { code: string };`
    And line 2 `export const failure = new Error('x');`
    Then it reports one `genericError` on `new Error('x')`

  @DL-122 @PC-045 @fix:none
  Scenario: an interface named Error does not hide the global
    Given line 1 `interface Error { code: string }`
    And line 2 `export const failure = Error('x');`
    Then it reports one `genericError` on the call `Error('x')`

  @DL-122 @PC-045 @fix:none
  Scenario: an interface named Error in a script does not hide the global
    Given line 1 `interface Error { code: string }`
    And line 2 `const failure = Error('x');`
    When ESLint reads the file as a script, where the interface joins the global name
    Then there is exactly one message and it is not fatal
    And it is `genericError` on the call `Error('x')`, at line 2, column 17

  @DL-122 @Q86 @fix:none
  Scenario: [regression] valid, a local value named Error beside a type of that name
    Given a type alias `Error` in the file and a function whose own variable `Error` is constructed
    Or a class `Error` and an interface `Error` declared side by side, and the class constructed
    Then nothing is reported

  @DL-122 @Q86 @fix:none
  Scenario: [regression] valid, a variable named Error in a script
    Given line 1 `var Error = function () {};`
    And line 2 `const made = new Error('x');`
    When ESLint reads the file as a script
    Then there is no message

  @DL-122 @fix:none
  Scenario: valid, test files are exempt
    Given the plain function that throws `new Error('x')`
    And the file under lint is `src/user.spec.ts`, `src/user.test.ts`, `test/helpers.ts` or `src/__tests__/user.ts`
    Then nothing is reported

  @DL-122 @fix:none
  Scenario: valid, uses of Error that build nothing
    Given `value instanceof Error`, `let failure: Error`, `Error.captureStackTrace(this)` and `class Bad extends Error {}`
    Then nothing is reported (a direct `extends Error` belongs to `no-name-class-mismatch`)

  @DL-122 @Q86 @Q89.7 @fix:none
  Scenario: [regression] the options schema rejects any option
    Given a probe with the metadata of the rule and a visitor that does nothing, so the rule body plays no part
    When ESLint loads the probe with the option `{ allow: ['Error'] }`
    Then ESLint refuses it with its schema error: the rule should not have more than 0 items
    And when ESLint loads the probe with no option, it accepts the configuration

  @DL-122 @Q89.7 @fix:none
  Scenario: the rule loads with no options
    Given the real rule
    When ESLint loads it with no option
    Then ESLint accepts the configuration

  @DL-122 @Q36 @fix:none
  Scenario: the catalogue row
    Given the catalogue row `no-generic-error`
    Then it is an enforce row with severity error, needs `syntax`, fix `none`, engine `L1`, status built, in no preset, citing lint-and-tooling-plan §3.2 #39
    And its only message id is `genericError`
    And what is exactly "A bare `new Error(...)` in app code has no name to recover by and no typed fields"
    And fix is exactly "Declare `class X extends NamedError('X')<{ ... }> {}` in the same file, under a short name that says what went wrong, and `fail(new X(...))`; `new TypeError(...)` / `new AggregateError(...)` stay allowed, and tests are exempt"
    And the message checks of the catalogue pass for it

  @DL-122 @fix:none
  Scenario: registered in the plugin and in no preset
    Given the loaded plugin
    Then `no-generic-error` is a registered rule and a member of `RuleName`
    And no generated preset and neither oxlint JSON preset holds `@better-effect/no-generic-error`
    And apart from `explicit-return-type` it is the only built row left out of every preset, until #611
