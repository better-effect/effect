---
'@better-effect/lint': patch
---

The user presets `recommended`, `strict` and `migrate-from-effect` enforce type-only imports with
`consistent-type-imports`. The flat configs gain a second entry for `.ts` files, and `BORROWED_TYPESCRIPT_FILES`
is exported. Breaking: ESLint users need the typescript-eslint plugin registered for those files.
