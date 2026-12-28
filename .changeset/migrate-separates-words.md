---
'@better-effect/lint': patch
---

The `migrate-*` rules keep a keyword apart from the code they write. `return((Effect)).succeed(1)` no longer becomes `returnop(…)`.
