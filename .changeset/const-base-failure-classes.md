---
'@better-effect/lint': patch
---

`no-duplicate-error-name` and `no-instanceof-failure` also read a `NamedError` base that a `const` holds. `no-instanceof-failure` offers no fix when the `const` is exported or read more than once, and its fix escapes a quote in the name string.
