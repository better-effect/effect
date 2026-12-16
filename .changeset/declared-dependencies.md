---
'@better-effect/lint': patch
'@better-effect/cli': patch
---

Installing `@better-effect/lint` or `@better-effect/cli` now brings every package that their built
files import. Before, loading either one outside our workspace failed with `ERR_MODULE_NOT_FOUND`.
