---
'@better-effect/lint': patch
---

A `migrate-*` rewrite that holds a division or a regular expression beside a comment now keeps its fix. Where the meaning of a slash is open, or the new code may hold JSX, the site is still reported without a fix.
