---
'@better-effect/cli': patch
---

`better-effect check` and `check --fix` now run the `strict` preset. They add `migrate-from-effect` when a file in scope imports Effect.

`--format=json` now prints one object, `{ "presets": [...], "findings": [...] }`, where it printed an array. `CheckOptions` and `CheckResult` have a new `presets` member, typed by the new `CheckPreset` type.
