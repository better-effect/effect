---
'@better-effect/core': minor
'@better-effect/kernel': minor
'@better-effect/lint': patch
'@better-effect/cli': patch
---

`runMain` runs one op as the whole program and sets the exit code. The kernel implements it and the core package exports it, with `DEFAULT_SIGNALS`, `DEFAULT_EXIT_TIMEOUT` and the types `MainOptions`, `MainArgs` and `MainSignal`. The lint message of `no-floating-promises` now names `runMain`. The `better-effect` bin starts through `runMain`.
