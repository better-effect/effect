Feature: check applies the H7 preset rules to a migrated project (T-1139)
  As a developer or an agent who migrated a project away from Effect
  I want `better-effect check` to flag a `_tag` read, an `unwrap` inside an op, an op that declares a dep it never reads and a `race`
  So that migrated code follows the name, unwrap, dependency and race conventions before it counts as done

  Background:
    Given a project in a temp directory with real files and a package.json that lists only better-effect packages
    And the check lints the sources with every rule of the migrate-from-effect preset, each at error
    And a finding has the rule `@better-effect/<rule>`, names the file and the line

  @T-1139 @DL-58
  Scenario: a `_tag` read on a failure is a no-underscore-tag finding
    Given src/tag.ts compares `e._tag` with a string, where `e` has a failure type
    When check runs
    Then there is one `@better-effect/no-underscore-tag` finding on src/tag.ts and the exit code is 1

  @T-1139 @DL-62
  Scenario: an `unwrap` of a use inside an op is an unwrap-at-edges finding
    Given src/unwrap.ts has an op whose body returns `unwrap(await use(settle(sub)))`
    When check runs
    Then there is one `@better-effect/unwrap-at-edges` finding on src/unwrap.ts and the exit code is 1

  @T-1139 @G8-EA-07
  Scenario: an op that declares a dep its body never reads is a no-unused-deps finding
    Given src/deps.ts has an op whose spec declares deps `db` and `clock` and whose body reads only `db`
    When check runs
    Then there is one `@better-effect/no-unused-deps` finding on src/deps.ts and the exit code is 1

  @T-1139 @DV-11
  Scenario: a `race` of ops is a race-semantics finding
    Given src/race.ts calls `race([a, b])` imported from core
    When check runs
    Then there is one `@better-effect/race-semantics` finding on src/race.ts and the exit code is 1

  @T-1139
  Scenario: the compliant forms are clean
    Given a source that compares `e.name`, calls `unwrap(await run(...))` in an exported handler function, reads every declared dep and uses `any`
    When check runs
    Then there are no findings and the exit code is 0

  @T-1139
  Scenario: exceptional, the findings of the new rules sit next to a leftover Effect import and do not replace it
    Given src/late.ts imports `effect/Schedule` and src/tag.ts reads `e._tag`
    When check runs
    Then the findings hold both the `no-effect-import` finding on src/late.ts and the `no-underscore-tag` finding on src/tag.ts
