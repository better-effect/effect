---
'@better-effect/schedule': patch
---

`retry` now follows its written contract:

- `times` is optional and defaults to the exported `DEFAULT_RETRY_TIMES` (3). The count also bounds a `policy`: whichever stops first ends the run. A call with a policy, or with no `times`, now stops after 3 extra tries.
- `elapsed` is read from the run clock's monotonic reading when it has one.
- The options take `delay` or `policy`, never both (the exported `Spacing` type). `{ delay, policy }` no longer compiles, and an untyped call that passes both throws a `RangeError`.
- `retryIf` may return any thenable.

The public exports of `retry` carry doc blocks.
