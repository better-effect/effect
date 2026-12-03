@cache @D-H7-12 @DL-60
Feature: memo keys (packages/cache)
  A memo key is a primitive: a string, number, bigint, boolean, null or undefined. Without a `key` option the first
  argument is the key, and a factory with no arguments keeps one entry under `undefined`. An explicit `key` builds
  the key from all arguments. Keys are compared with SameValueZero. The compile-time rules are in
  memo-keys-types.feature.md.

  @D-H7-12
  Scenario: [memo-keys:1] one primitive argument is its own key (valid)
    Given `memo((id: number) => load(id))` with no options
    When it is run with 1, 1 and 2
    Then the factory ran twice, once for 1 and once for 2
    And the second run with 1 is a hit that returns the first value

  @D-H7-12
  Scenario: [memo-keys:2] a factory with no arguments keeps one entry under undefined (valid)
    Given `memo(() => load())` with `capacity: 1` and a `ttl` spy
    When it is run three times
    Then the factory ran once and every run returned that value
    And the `ttl` spy received `undefined` as the key
    And the third run is still a hit, because there is exactly one entry

  @D-H7-12
  Scenario: [memo-keys:3] every primitive value is its own key, compared with SameValueZero (valid)
    Given a single-argument factory without `key`
    When it is run twice with each of the keys 0, '1', 1, 1n, true, null, undefined and NaN, then with -0, and once more with each key
    Then every run after the first one for a key is a hit
    And the run with -0 is a hit that returns the result stored for 0
    And every distinct value has its own entry, so '1' and 1 do not share and NaN matches NaN

  @Q86
  Scenario: [memo-keys:4] [regression] an explicit key wins over the arguments (valid)
    Given a factory `(prefix, index) => load(prefix, index)` memoised with `key: (prefix, index) => prefix + ":" + index` and a `ttl` spy
    When it is run with ('x', 1) twice and then with ('x', 2)
    Then the factory ran twice
    And the `ttl` spy received what `key` returned, "x:1" and then "x:2"

  @PC-019
  Scenario: [memo-keys:4b] the key callback given at the memo call still decides the key (valid)
    Given `const options = { key: (id) => id }` and `memo(factory, options)`
    When `options.key` is replaced by `() => 'same'` after the memo call and the op is run with 'a' and then 'b'
    Then the factory ran twice, once for each argument

  @PC-019
  Scenario: [memo-keys:4c] a key callback that returns undefined is used as the key (valid)
    Given an explicit `key: () => undefined` and a `ttl` spy
    When the op is run with 'a' and then 'b'
    Then the factory ran once, because the first argument is not used in place of the returned key
    And the `ttl` spy received `undefined` as the key

  @EA-11 @PC-050
  Scenario: [memo-keys:6] a key that is not a primitive memo key is a TypeError defect and leaves the cache untouched (invalid)
    Given a JavaScript caller that bypasses the types, and a memo with `capacity: 1` that holds an entry for 'a'
    When the op is run with an object, a function or a symbol as the key, either as the `key` result or as the first argument with no `key`
    Then the run ends with a defect that is a TypeError with exactly one of these messages, by the type given
      | object   | memo: a key must be a string, number, bigint, boolean, null or undefined; got object   |
      | function | memo: a key must be a string, number, bigint, boolean, null or undefined; got function |
      | symbol   | memo: a key must be a string, number, bigint, boolean, null or undefined; got symbol   |
    And the factory is not called for that run
    And the next run with 'a' is still a hit, so the rejected run evicted nothing

  @Q86
  Scenario: [memo-keys:7] [regression] a key function that throws ends the run with that defect (exceptional)
    Given a `key` function that throws boom for one argument
    When the op is run with that argument
    Then the run ends with the defect boom
    And the factory is not called
    And a later run with an argument whose key works loads normally

  @PC-004
  Scenario: [memo-keys:8] the package entry has no default key constant (valid)
    Given the package entry `@better-effect/cache`
    When it is imported at run time
    Then it exports no `DEFAULT_MEMO_KEY`
    And it still exports `memo`
