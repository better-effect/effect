---
'@better-effect/lint': patch
'@better-effect/cli': patch
---

The `strict` preset now switches on `airlock-at-edges` as an error, and `adopt` as a warning. It reports an `airlock(...)` call outside the `airlocks/` folder of the source root or of the project root. Set `airlockDirs` of the rule for another layout. `recommended` and `migrate-from-effect` still accept an airlock in any file. `better-effect check` now passes the options of a preset to its rules.
