---
'@better-effect/lint': patch
---

`no-zod-classic-in-mini` has an autofix: `--fix` rewrites `.optional()`, `.nullable()`, `.default(v)`, `.refine(p)`, `.transform(f)` and a `.min(n)` or `.max(n)` on a known schema kind to the `zod/mini` form. It keeps the report and changes nothing when a needed helper is not in scope, the kind is not known, or the edit would lose a comment.
