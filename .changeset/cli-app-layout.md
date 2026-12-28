---
'@better-effect/cli': patch
---

`upgrade` writes `deps.ts`, `config.ts` and `ops/` for each app and keeps files that exist. `UpgradeStages` has a new `appLayout` member. `ParsedUpgradeArgs` is a union on `kind` (`'ok'` or `'invalid'`) and no longer on `ok`.
