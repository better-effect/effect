---
'@better-effect/schedule': patch
---

A `breaker` over a store that does not answer asks it again only after 5000 ms. The calls in between use the memory counters and do not wait for the store.
