@cache @D-H7-12 @EA-11 @Q85
Feature: memo key types (packages/cache, compile time)
  The key types of `memo` are checked by the compiler only, so every scenario says that code compiles or fails to
  compile. There is no run-time step.

  @D-H7-12
  Scenario: [memo-keys-types:1] the key family (valid and invalid)
    Given the types `MemoKey`, `DefaultKey` and `KeyArg` from the package entry
    Then it compiles that `MemoKey` is exactly string, number, bigint, boolean, null or undefined
    And it compiles that `DefaultKey<[]>` is undefined and `DefaultKey<[id: string]>` is string
    And it compiles that `KeyArg<string>` is `[key: string]` and `KeyArg<string | undefined>` is `[key?: string | undefined]`
    And assigning a symbol to a `MemoKey` fails to compile

  @EA-11
  Scenario: [memo-keys-types:2] keys that are not primitive memo keys are rejected (invalid)
    Then a factory with one object argument and no `key` fails to compile
    And a factory with two arguments and no `key` fails to compile
    And a `key` that returns an object fails to compile
    And a `key` that returns a symbol fails to compile

  @PC-106
  Scenario: [memo-keys-types:3] one primitive argument needs no key (valid)
    Given `memo((id: number) => op)`
    Then it compiles, and the result is assignable to `Memoized<[id: number], A, E, R>`

  @Q85
  Scenario: [memo-keys-types:4] options typed on their own follow the arguments of the factory (valid and invalid)
    Then `MemoOptions<[], A, E>` holding only a numeric `ttl` compiles and is accepted by `memo(() => op, options)`
    And `MemoOptions<[], A, E>` holding a `ttl` function of the result and a `MemoKey`, and a `capacity`, compiles and is accepted
    And `MemoOptions<[id: string], A, E>` holding a `key` compiles and is accepted by `memo((id: string) => op, options)`
    And `MemoOptions<[], A, E>` holding a `key` function fails to compile
    And `MemoOptions<[id: string], A, E>` without `key` fails to compile

  @Q102 @DL-180
  Scenario: [memo-keys-types:5] zero-argument options with a key are written inline or inferred (invalid and valid)
    Given the options `{ key: () => 'fixed' }` for a factory with no arguments
    Then annotating them as `MemoOptions<[], A, E>` fails to compile
    And the same options written inline in the `memo` call compile
    And options with a `key` and a `ttl`, held in a variable without annotation, compile in the `memo` call
