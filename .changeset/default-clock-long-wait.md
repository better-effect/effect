---
'@better-effect/core': patch
---

The default clock now waits a duration above 2147483647 ms in full, rounded up to whole milliseconds; before, such a
wait ended after about 1 ms. `sleep(Infinity)` now waits until its signal aborts.
