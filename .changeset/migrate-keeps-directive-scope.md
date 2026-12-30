---
'@better-effect/lint': patch
---

The `migrate-*` rules keep the scope of lint and TypeScript directives. A rewrite that carries a directive together with the code it governs is now applied. A rewrite is reported without a fix when it changes or separates that code, or moves code into or out of what a directive covers, also when the directive is outside the rewritten range.
