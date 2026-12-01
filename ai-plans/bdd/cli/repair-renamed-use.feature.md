Feature: repair widens the spec of an op whose context member `use` was renamed (T-1391)
  As the repair stage of the upgrade
  I want a `use: error not declared` diagnostic at the argument of `use2(...)` to widen the op that destructures `{ use: use2 }`
  So that renaming a nested op's context members (to keep `no-shadow` clean) does not stop repair from typing that op (router src/cli/endpoint.ts:213)

  Background:
    Given a project in a temp directory and a fake tsc that prints scripted output per round

  Scenario: a call of the renamed member is read like a call of `use`
    Given an outer op `async ({ use }) => ...` holding `const inner = op<{ errors: never }>()(async ({ use: use2 }) => use2(load('x')))`
    And a diagnostic "use: error not declared: NotFound" at `load('x')`
    When repairLoop runs
    Then the nested op spec is `{ errors: ErrorOf<ReturnType<typeof load>> }`
    And the outer op spec is unchanged

  Scenario: a call of a name that no context parameter binds to `use` is not read (invalid)
    Given a nested op `async ({ fail: use2 }) => use2(load('x'))` and the same diagnostic
    When repairLoop runs
    Then no file changes and the diagnostic remains
