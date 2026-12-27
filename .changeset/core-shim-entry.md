---
'@better-effect/core': patch
'@better-effect/kernel': patch
---

New entry `@better-effect/core/shim`: imported first, it installs `AbortController`, `AbortSignal`, `abort`, `any`,
`timeout` and `throwIfAborted` where the host has none. A missing platform feature that core needs now fails with a
`TypeError` that names the feature and this import, in place of a `ReferenceError`.
