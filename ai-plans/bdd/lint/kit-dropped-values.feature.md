# Feature: the values a compound expression statement drops (#605)

Task: #605 (DL-137; owner decision Q89.9). Spec: `packages/lint/test/kit/ast.spec.ts`.

```gherkin
Feature: droppedValues lists the values a compound expression statement drops (kit)
  As a rule author of no-floating-op and no-orphan-promise
  I want one list of the values that a compound statement throws away
  So that both rules judge the same parts and no part is judged twice or skipped

  # kit: droppedValues
  Scenario: the value parts of a compound expression, in source order (valid)
    Given `ready && use(sub)`, `ready ? one() : two()`, `(one(), two(), three())`, `ready && (other ? one() : two())` and `(ready && use(sub))`
    Then droppedValues gives `use(sub)`; `one()`, `two()`; `one()`, `two()`, `three()`; `one()`, `two()`; and `use(sub)`

  Scenario: a plain expression gives itself, and a test position is never a value (invalid)
    Given `use(sub)`, `ready`, `use(sub) && ready` and `use(sub) ? one() : two()`
    Then droppedValues gives `use(sub)`; `ready`; `ready`; and `one()`, `two()`

  Scenario: a malformed node gives no value (exceptional)
    Given a hand-built record `{ type: 'LogicalExpression', operator: '&&', left: { type: 'Identifier', name: 'ready' } }` with no `right`
    Then droppedValues gives an empty list and does not throw
```
