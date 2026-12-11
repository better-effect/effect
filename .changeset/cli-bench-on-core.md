---
'@better-effect/cli': patch
---

The bench runtime is built on `@better-effect/core`, a new runtime dependency of the cli. `BenchError` is now a `NamedError`, and the doc comments of the converted files are removed. Exit codes and messages are unchanged.
