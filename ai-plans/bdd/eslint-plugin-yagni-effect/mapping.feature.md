# Feature: mapping H7 content (T-1190)

  [h7-content] Scenario: no stale token in any replacement text (SP-16, DL-58)
    Given every MAPPING replacement and every MODULE_FATES target
    Then none contains a ".ok" property access, an "_tag" access or the word "adapter"
    And none still carries the open question Q-C08-03

  [h7-content] Scenario: the stale-token check itself (invalid and exceptional input)
    Given a text with "r.ok", one with "e._tag", one with "an adapter", one with "Q-C08-03" and an empty text
    Then the check flags the first four and accepts the empty text and a text with "r.kind === 'ok'"

  [h7-content] Scenario: raceFirst and raceAllFirst are decided (DL-59)
    Then both rows are core rows that show race, say first to settle like Promise.race and name Effect's race as any
    And both carry DL-59, and so do Effect.race and Effect.raceAll

  [h7-content] Scenario: result checks read the kind (SP-16)
    Then Effect.isSuccess, Effect.isFailure, Effect.fromResult, Effect.partition, Effect.validate, Exit.isSuccess and Exit.isFailure all mention a "kind" check

  [h7-content] Scenario: error discriminants read name (SP-16)
    Then Effect.catchReason, catchReasons, unwrapReason, tapError, tapErrorTag and TagsWithReason read "name"
    And the Filter and Result module fates say "x.name" and "r.kind === 'ok'"

  [h7-content] Scenario: sequential zips and airlock without retry (DL-59, DL-54)
    Then Effect.zip and Effect.zipWith show "concurrency: 1"
    And Effect.tryPromise shows "retryOnError: false" and DL-54

  [h7-content] Scenario: entry points and detached work live in recipes
    Then the Runtime module fate names the process-main recipe airlocks/main.ts
    And Effect.forkDetach names recipes for waitUntil
