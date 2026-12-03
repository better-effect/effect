---
'@better-effect/test': patch
---

In real mode `fakeClock` now waits a duration above 2147483647 ms in full instead of ending it after about 1 ms. A real-mode `sleep(Infinity)` now waits until its signal aborts.
