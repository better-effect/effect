---
'@better-effect/test': patch
---

The assertion error of `expectOk` and `expectFailure` is now a `NamedError` named `AssertionError`.
Messages are unchanged, except that a cyclic value or a nested `bigint` now prints in full, and a failure whose `name` getter throws now surfaces that throw.
The doc comments of the two functions are removed.
