---
'@better-effect/lint': patch
---

New rule `no-undeclared-use` reports a `use()` call whose sub-op needs a failure or a dep that the op does not declare, and names what to declare. The `recommended`, `strict`, `migrate-from-effect` and `typed` presets hold it at `error`. `@better-effect/lint/internal` now exports `findUndeclaredUses` and the type `UndeclaredUse`, which `better-effect repair` will share.
