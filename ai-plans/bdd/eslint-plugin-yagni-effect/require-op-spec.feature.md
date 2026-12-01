# yagni-effect/require-op-spec

Enforcer rule. An op body that uses `fail` or `deps` must declare them in the spec type argument of `op<Spec>()`; without a spec, `E` is `never` and `deps` is `{}` (core.d.ts, `op`), so such code does not type-check or silently loses precision. The rule gives a readable early message and forbids `any` inside a spec.

Rule contract:
- Message ids: `missingSpec` (body reads `fail`, `deps`, or the whole context member `.fail` / `.deps`, but the `op()` call has no type argument), `anyInSpec` (the spec type argument contains `any` anywhere, including inside `errors` or `deps`).
- No options, no autofix, no suggestion (`@fix:none`): the correct error union depends on the program.
- Detection is syntactic. Usage of `fail` / `deps`: a destructured parameter of the body that names them and whose binding is referenced in the body, or a member access `<param>.fail` / `<param>.deps` where the parameter is an identifier. Usage inside a nested op body is attributed to the nested `op` call only.
- Only calls of `op` imported from `@better-effect/core` (alias aware) are examined.
- Syntax-only; identical on oxlint, ESLint and rslint.

```gherkin
@rule:require-op-spec @enforcer
Feature: yagni-effect/require-op-spec

  Background:
    Given the rule "yagni-effect/require-op-spec" is enabled at severity error
    And the file under lint is "src/sample.ts"
    And the host is any of oxlint, ESLint or rslint
    And "op" is imported from "@better-effect/core" and "E" is a NamedError class

  @fix:none @rule:require-op-spec @enforcer
  Scenario: spec declared
    Given the source
      """ts
      op<{ errors: E }>()(async ({ fail }) => fail(new E()))
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:require-op-spec @enforcer
  Scenario: fail used without a spec
    Given the source
      """ts
      op()(async ({ fail }) => fail(new E()))
      """
    When the rule runs
    Then it reports missingSpec at 1:1

  @fix:none @rule:require-op-spec @enforcer
  Scenario: deps used without a spec
    Given the source
      """ts
      op()(async ({ deps }) => deps.db)
      """
    When the rule runs
    Then it reports missingSpec at 1:1

  @fix:none @rule:require-op-spec @enforcer
  Scenario: any inside the spec
    Given the source
      """ts
      op<{ errors: any }>()(async ({ fail }) => fail(new E()))
      """
    When the rule runs
    Then it reports anyInSpec at 1:15

  @fix:none @rule:require-op-spec @enforcer
  Scenario: any inside deps
    Given the source
      """ts
      op<{ deps: { db: Array<any> } }>()(async ({ deps }) => deps.db)
      """
    When the rule runs
    Then it reports anyInSpec at 1:28

  @fix:none @rule:require-op-spec @enforcer
  Scenario: no fail and no deps means no spec is needed
    Given the source
      """ts
      op()(async ({ signal }) => f(signal))
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:require-op-spec @enforcer
  Scenario: whole context parameter used through member access
    Given the source
      """ts
      op()(async (ctx) => ctx.fail(e))
      """
    When the rule runs
    Then it reports missingSpec at 1:1

  @fix:none @rule:require-op-spec @enforcer
  Scenario: destructured name that is never used does not count
    Given the source
      """ts
      op()(async ({ fail, signal }) => f(signal))
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:require-op-spec @enforcer
  Scenario: nested op is judged on its own
    Given the source
      """ts
      op<{ errors: E }>()(async ({ use, fail }) => {
        const inner = op()(async ({ deps }) => deps.db)
        return fail(new E())
      })
      """
    When the rule runs
    Then it reports missingSpec at 2:17 for the inner op only

  @fix:none @rule:require-op-spec @enforcer
  Scenario: aliased import is still recognised
    Given the source
      """ts
      import { op as makeOp } from '@better-effect/core';
      makeOp()(async ({ fail }) => fail(new E()))
      """
    When the rule runs
    Then it reports missingSpec at 2:1

  @fix:none @rule:require-op-spec @enforcer
  Scenario: an unrelated function named op is ignored
    Given the source
      """ts
      import { op } from './my-own-op.ts';
      op()(async ({ fail }) => fail(1))
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:require-op-spec @enforcer
  Scenario: Same output in oxlint, ESLint and rslint
    Given the source of "fail used without a spec"
    When the rule runs in each of the three hosts
    Then each host reports missingSpec at 1:1 with the same message and no fix

  @fix:none @rule:require-op-spec @enforcer
  Scenario: Idempotent second pass
    Given the rule offers no fix
    When the rule runs twice on the same source
    Then both runs give identical reports
```
