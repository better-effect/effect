---
'@better-effect/schema': patch
'@better-effect/cli': patch
---

`ParseError` and `BenchError` extend `NamedError` directly, with no change for callers.
