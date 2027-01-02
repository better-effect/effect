---
'@better-effect/lint': patch
---

`no-unsafe-transient` and `no-leaked-secret` also read a `NamedError` base that a `const` holds. `transient-flag` also reads such a base inside `Object.freeze`.
