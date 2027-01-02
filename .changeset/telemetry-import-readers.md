---
'@better-effect/lint': patch
---

`migrate-pipe` and `migrate-gen` no longer react to an import from `@effect/opentelemetry`: only an import from
`effect` marks code that still needs a rewrite. The `migrate-imports` report of `NodeSdk` and `WebSdk` now starts
with the code to write.
