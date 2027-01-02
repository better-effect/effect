---
'@better-effect/lint': patch
---

A `migrate-*` rewrite that itself binds the name of a better-effect import that it mentions, as a callback parameter, a `const` or a `using`, is reported without a fix.
