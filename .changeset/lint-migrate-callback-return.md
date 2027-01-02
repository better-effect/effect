---
'@better-effect/lint': patch
---

`better-effect upgrade` now rewrites a value combinator that an Effect callback returns, such as `Effect.flatMap(load, (x) => Effect.ignore(save(x)))`, with its deps, and names the `op` that it writes for `Effect.ignore` and `Effect.orDie`.
