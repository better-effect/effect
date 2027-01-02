---
'@better-effect/lint': patch
---

`migrate-schema` rewrites an Effect tagged struct or tagged union that stays in its file to a `zod/mini` schema with `kind`. It reports each other tagged schema and leaves its text as it is.
