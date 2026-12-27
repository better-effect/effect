---
'@better-effect/lint': minor
---

The rule `no-wildcard-module-syntax` reports `import * as`, `import type * as`, `export *`, `export type *`, `export * as` and `export type * as`. The fix is to import or re-export the names the file uses. It is on in the `recommended`, `strict` and `migrate-from-effect` presets.
