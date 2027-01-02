---
'@better-effect/lint': minor
---

The new rule `no-manual-cause` reports a hand-written read of the value behind a failed `Result`, and names `causeOf` as the fix. `strict` runs it as an error and `adopt` as a warning. It edits the code only where the replacement is safe. `RuleName` has the new member `no-manual-cause`.
