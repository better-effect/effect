---
'@better-effect/cli': patch
---

`better-effect upgrade` now adds the package of a namespace re-export, such as `export * as z from 'zod/mini'`, to `package.json`.
