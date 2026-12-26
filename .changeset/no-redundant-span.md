---
'@better-effect/lint': minor
---

The lint rule `no-traced-single-op` is renamed to `no-redundant-span`. The old id is removed with no alias before v1: update `@better-effect/no-traced-single-op` in your configs to `@better-effect/no-redundant-span`. The rules `max-wrapper-depth`, `suggest-extract`, `no-dynamic-span-name` and `no-leaked-secret` now match `withSpan` from `@better-effect/opentelemetry`, and they no longer match `traced` from `@better-effect/otel`.
