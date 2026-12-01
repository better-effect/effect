# Kit option helpers read bracketed keys (T-1286)

A rule that asks "does this options object set key K" must see `{ ['K']: v }` as K, and must not claim K is absent when the object has a bracketed key it cannot read (`{ [k]: v }`).

```gherkin
Feature: kit option-object helpers and bracketed keys

  Scenario: objectProperty reads a bracketed string-literal key
    Given { x: 1, ["s"]: 2, [z]: 3 }
    Then objectProperty finds "s", finds "x", and does not find "z"

  Scenario: hasOpaqueKey flags a bracketed key that is not a string literal
    Given { x: 1, ["s"]: 2 } or { ...a } or {} then hasOpaqueKey is false
    And { [k]: 1 } or { [f()]: 1 } or { [1]: 1 } then hasOpaqueKey is true
    And a non-property entry never counts

  Scenario: no-unbounded-repeat
    Given repeat(poll, { ['times']: 3 }) then nothing is reported
    And repeat(poll, { [k]: 3 }) is not inspected, so nothing is reported
    And run(repeat(poll), deps, { ['signal']: signal }) and run(repeat(poll), deps, { [k]: 1 }) exempt the repeat
    And repeat(poll, { ['delay']: 5 }) is still reported

  Scenario: no-unbounded-capacity
    Given channel({ ['capacity']: Infinity }) then it reports at the Infinity
    And channel({ [k]: Infinity }) reports nothing

  Scenario: no-unlisted-secret
    Given options { ['secrets']: [['token']] } then the listed path is not reported
    And options { [k]: x } are unreadable, so the secret is reported without a suggestion

  Scenario: failures recipes
    Given opRoute(op, { ['failures']: {} as any }) then no-unmapped-failure reports widenedFailures
    And opRoute(op, { ['failures']: { DbError: 500 } }) with a leaky DbError then no-leaky-failure-body reports it
```

Unit tests are generated from this BDD description.
