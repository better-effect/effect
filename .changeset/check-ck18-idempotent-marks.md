---
'@better-effect/cli': patch
---

`better-effect check` reports CK-18: an `idempotent(` call that the last upgrade wrote and that the
migration report does not list fails the run. The report counts the `idempotent(` calls that each file
had before the run, in the optional member `idempotentCallsBefore`. A hand-written `idempotent(` call
gets no entry in `idempotentMarks` when the codemod can tell it apart from a call that it wrote.

Breaking: `parseCheckArgs` now returns `Result<CheckOptions, string>` from `@better-effect/core`.
Replace checks of `ok` with checks of `kind`. Read `value` on success and `error` on failure. The
command flags and the usage messages are unchanged.
