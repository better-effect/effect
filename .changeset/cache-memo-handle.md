---
'@better-effect/cache': patch
'@better-effect/kit': patch
---

A `memo` is now typed as a handle with the members `invalidate`, `invalidateIf`, `invalidateAll`, `refresh`, `peek`, `set`, `has` and `size`, and `Memoized` takes the key type as a fifth type parameter.
