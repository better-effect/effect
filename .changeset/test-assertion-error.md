---
'@better-effect/test': minor
'@better-effect/kit': minor
---

The error that `assertOk` and `assertFailure` throw now has `actual`, `expected` and `operator`, so a test runner prints a diff. The new type `TestAssertionError` describes it, and its `name` stays `AssertionError`. A value that is no result, such as a promise, is refused with a message that says how to fix the call.
