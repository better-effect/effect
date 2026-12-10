# Feature: yagni-effect/no-retry-if (packages/lint, src/rules/no-retry-if.ts)

Catalogue row #21 `no-retry-if` (QG-12; owner decisions Q17 and Q87), severity error, needs TYPES, fix `fix`, engine L2 (ESLint with typescript-eslint and a project service; oxlint and rslint give plugin rules no program), letter R (recommended, strict, migrate-from-effect, typed). Rule name in configs: `@better-effect/no-retry-if`. No options.

`retryIf` decides on the value an op returns and `retryOnError` decides on its typed failure. An error predicate under `retryIf` receives the value at run time, so failures are silently never retried. The rule reports it only when the type checker proves that the predicate takes the error.

Message ids and texts ("what is wrong. Fix: how"):

- `retryIfTakesError`: "`retryIf` decides on the returned value, but the types show this predicate takes the error. Fix: Rename the key to `retryOnError`"
- `retryIfDoesNotFitRetryOnError`: "`retryIf` decides on the returned value, but the types show this predicate takes the error, and as written it does not fit `retryOnError`. Fix: Move the predicate to `retryOnError`, widen its parameter to every error of the op and return a boolean or a promise of one"
- `retryOnErrorAlreadySet`: "`retryIf` decides on the returned value, but the types show this predicate takes the error, and `retryOnError` is already set. Fix: Move this check into `retryOnError` and remove `retryIf`"

Rule contract:

- The call: `retry` of `@better-effect/schedule` (also through `@better-effect/kit/schedule`, an alias or a namespace member), reached through the import binding, with an object literal as its second argument that has a `retryIf` key. A `retry` of any other package, a local function and a binding that shadows the import are not this call.
- A and E come from the resolved signature of the call: A is the parameter of the instantiated `retryIf` callback V; E is the parameter of the callable member T of the instantiated `retryOnError`.
- F is the type of the `retryIf` value. It is judged only when it has exactly one call signature; P is the first parameter type of that signature.
- Report only when A, E and P exist, none of them is `any` or `unknown`, P is assignable to E, P is not assignable to A, and F as a whole is not assignable to V.
- The report is on the `retryIf` key. The key is renamed by an autofix only when F as a whole is assignable to T; otherwise there is no fix. When the object already has `retryOnError`, or has a spread or a bracketed key that is not a string literal, there is no fix either. There is never a suggestion.
- Without type information the rule returns no listeners: no report, no crash.

In the scenarios `load` is `Op<Page, HttpError | RateLimitError>`; both errors are classes with a literal `name`, and `Page` has a required field. Typed scenarios run in ESLint 10 with typescript-eslint and a project service over `test/fixtures/typed`.

```gherkin
@rule:no-retry-if @catalogue:21 @typed @QG-12 @Q17 @Q87
Feature: no-retry-if

  Scenario: typed: a predicate that takes every error of the op is renamed to retryOnError
    Given `retryIf` is a predicate over `HttpError | RateLimitError` on `load`
    Or the same shape over an op marked Idempotent whose errors include TimeoutLimitError
    Or `retry` is imported under another name, or reached as a member of a namespace import
    Or `retry` is imported from `@better-effect/kit/schedule`
    Then it reports `retryIfTakesError` on the key and the fix renames only the key to `retryOnError`

  Scenario: typed: the fix keeps the form of the key
    Given the key is written in single or double quotes, bracketed as a string, as a method, or as a shorthand
    Then the fix keeps the quotes, the brackets and the method, and a shorthand becomes `retryOnError: retryIf`

  Scenario: typed: a predicate that does not fit retryOnError is reported without a fix
    Given a predicate over one error of two, written inline or declared in the file
    Or a predicate over every error that returns a number
    Then it reports `retryIfDoesNotFitRetryOnError` on the key, with no fix and no suggestion

  Scenario: typed: retryOnError is already set
    Given the options also hold `retryOnError`, before or after `retryIf`
    Then it reports `retryOnErrorAlreadySet` on the key, with no fix and no suggestion

  Scenario: typed: the options may hold retryOnError out of sight
    Given the options also hold a spread element, or a bracketed key that is not a string literal
    Then it reports `retryIfTakesError` with no fix and no suggestion

  Scenario: [regression] typed: a retryIf key written twice is reported without a fix
    Given `retryIf` over every error of the op, and after it a second bare `retryIf` whose predicate takes the value
    Given the same with the second key written in quotes, as `'retryIf'`
    Given the same with the second key bracketed as a string literal, as `['retryIf']`
    Then it reports `retryIfTakesError` once, on the first `retryIf` key, with no fix and no suggestion
    And no fix is offered because JavaScript keeps the last key, so renaming the first would revive an overwritten predicate

  Scenario: typed valid: the predicate takes the value, or the types do not prove the channel
    Given a predicate whose parameter is typed by its context, or is the value type
    Or the value and the error are the same class, even on an op whose value is HttpError
    Or the op is typed any, or the parameter is unknown or untyped, or the op never fails
    Or the parameter is a supertype of the errors, such as Error
    Then nothing is reported

  Scenario: typed valid: the predicate may be meant for the value
    Given a predicate with two call signatures, whether or not it fits retryIf
    Or a predicate with one signature that fits retryIf, because its parameter is a supertype of the value
    Or an op that never succeeds
    Then nothing is reported

  Scenario: typed valid: not the call this rule judges
    Given `retry` of another @better-effect package with the signature of schedule's
    Or a `retry` of another module, a local function `retry`, or a parameter that shadows the import
    Or options that are not an object literal, a missing argument, empty options
    Or `retryIf: undefined`, or a `retryIf` value that cannot be called
    Then nothing is reported and nothing throws

  Scenario: exceptional: no type information
    Given ESLint without a project service, and oxlint
    When the rule runs on an error predicate under retryIf, and on `retry()`
    Then nothing is reported and nothing throws

  Scenario: the rule takes no options
    When ESLint loads the rule with no option, it accepts the configuration
    And with any option it refuses it

  Scenario: the report texts come from the catalogue
    Then the rule holds exactly the messages of its catalogue row, for the three message ids above
```
