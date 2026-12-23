---
'@better-effect/lint': minor
---

The new rule `fallible-returns-result` reports an exported function that can fail but declares no `Result<T, E>` or op as its return type. In an airlock file it reports every function that declares neither, and every one-line wrapper. `RuleName` has the new member `fallible-returns-result`, and its options are `airlockDirs` and `airlockModules`.
