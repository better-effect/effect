---
'@better-effect/cli': patch
'@better-effect/lint': patch
---

`no-undeclared-use` now also reports a `use()` in a helper that takes an `OpContext`, and an undeclared dep of a sub-op in `waitUntil`. `UndeclaredUse.opNode` is `undefined` for a helper. `better-effect repair` adds a missing dep of `waitUntil` to the spec of the op.
