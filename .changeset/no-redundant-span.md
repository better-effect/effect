---
'@better-effect/lint': minor
---

The lint rule `no-traced-single-op` is renamed to `no-redundant-span`. The old id is removed with no alias before v1: update `@better-effect/no-traced-single-op` in your configs to `@better-effect/no-redundant-span`. The rules `max-wrapper-depth`, `suggest-extract`, `no-dynamic-span-name` and `no-leaked-secret` now match `withSpan` from `@better-effect/opentelemetry`, and they no longer match `traced` from `@better-effect/otel`. They ignore a local name that hides the import. `suggest-extract` compares strings, templates and option keys as written, so two span names that differ only in spaces are two combinations. A rule that looks for a call of an import now also finds it in a parameter default when the function body declares the same name, and it no longer takes a local alias such as `import x = N.y` for the import.
