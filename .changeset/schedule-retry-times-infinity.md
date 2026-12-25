---
'@better-effect/schedule': patch
---

`retry` now accepts `times: Infinity`: it retries until the op succeeds, a stop option ends it, or the run is aborted. Other values that are not a non-negative safe integer are still refused with a `RangeError`.
