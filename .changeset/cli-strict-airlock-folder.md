---
'@better-effect/cli': patch
'@better-effect/lint': patch
---

In a project whose ESLint config sets `airlock-at-edges` to error, as `strict` does, the codemod writes one `noRetryAirlock` helper into an `airlocks/` folder and imports it, instead of writing inline airlocks. The migration report lists each file that stands in the way. Other projects keep inline airlocks.
