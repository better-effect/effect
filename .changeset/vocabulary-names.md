---
'@better-effect/kernel': patch
'@better-effect/core': patch
'@better-effect/test': patch
'@better-effect/kit': patch
'@better-effect/cli': patch
'@better-effect/lint': patch
---

Public names follow the decided vocabulary (DL-168, G4 Vocabulary Q59, Q64 and Q65 for RunOptions, assertOk, assertFailure and setTime). The type `RunContext` is now `RunOptions`, and its field `detachGraceMs` is now `detachGrace`. The test helpers `expectOk` and `expectFailure` are now `assertOk` and `assertFailure`. The method `set` of `FakeClock` is now `setTime`, and its `RangeError` text names `setTime`. The option `minMs` of the lint rule `no-suspicious-duration` is now `minimum` (DL-565), and its message names the value with `{{minimum}}`. The suggestion id `expectOk` of the lint rule `no-ignored-outcome` is now `assertOk`. The `migrate-from-effect` preset now writes `assertOk`, `assertFailure`, `setTime` and `withSpan`. The types `RuleId`, `GroupId` and `GeneratedModuleId` of `@better-effect/lint` and `@better-effect/cli` are now `RuleID`, `GroupID` and `GeneratedModuleID`. The old names are removed with no alias before v1.
