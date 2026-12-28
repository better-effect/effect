---
'@better-effect/lint': patch
---

The new repository rule `no-unreachable-rethrow` reports `unreachable(...)` that rethrows a `Result` of kind `defect` or `aborted`, and suggests `panic(causeOf(result))`. It needs type information.
