# core/declared-errors (type scenarios)

Source: DL-119, D-30. The quick-fix of the lint rule `no-throw-in-op` writes these ops; this fixture proves that the
code it writes compiles against the core types, and that the code it refuses to write would not. Compiled by the
package typecheck (test/tsconfig.spec.json); nothing here runs.

```gherkin
@core @DL-119 @regression
Feature: core/declared-errors (compile time)
  As an author of ops
  I want the declaring quick-fix to write code that type-checks
  So that one suggestion leaves no new type error behind

  @DL-119 @regression
  Scenario: the declared outputs compile
    When an op declares the failure in a new spec, in a spec without errors, in a union, behind a quoted key,
      behind an inferred context parameter, or beside an outer fail that its body never reads
    Then each compiles

  @DL-119 @regression @invalid
  Scenario: a fail without a declaration does not compile
    When an op without a spec returns fail with a failure
    Then the compiler reports an error

  @DL-119 @regression @invalid
  Scenario: a fail declared through an optional errors member does not compile
    When the spec declares errors as an optional member and the body returns fail with the failure
    Then the compiler reports an error

  @DL-119 @regression @invalid
  Scenario: a fail through an annotated narrower context does not compile
    When the body annotates its context with the old errors and calls ctx.fail with the new failure
    Then the compiler reports an error

  @DL-119 @regression @invalid
  Scenario: a fail through a shadowing local does not compile
    When a local named ctx or fail hides the failure access where the op fails
    Then the compiler reports an error

  @DL-119 @regression @invalid
  Scenario: a new fail parameter that captures an outer fail does not compile
    When the body calls an outer fail without arguments and gets a fail parameter of its own
    Then the compiler reports an error on that call
```

Unit tests are generated from this BDD description.
