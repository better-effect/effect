---
'@better-effect/lint': patch
---

`recommended` and `adopt` now warn on `@typescript-eslint/no-namespace`, and `strict` now errors. The type-checked tiers include their base tier, so `recommended-type-checked` warns and `strict-type-checked` errors. `migrate-from-effect` does not enable it. The catalogue lists the two promise rules, `no-floating-promises` and `no-misused-promises`, for the type-checked tiers only.
