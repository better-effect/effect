---
'@better-effect/lint': patch
---

The `migrate-cache` rule writes `users.invalidateAll()` for `Cache.invalidateAll(users)`. It wrote
`users.clear()`, a method that a memo does not have.
