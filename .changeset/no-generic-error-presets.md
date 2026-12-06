---
'@better-effect/lint': patch
---

The user presets `recommended`, `strict` and `migrate-from-effect` report a bare `new Error(...)` outside tests as an
error with `no-generic-error`. Breaking: declare a named class instead, `class X extends NamedError('X')<{ ... }> {}`,
and `fail(new X(...))`. Platform `TypeError` and `AggregateError` stay allowed.
