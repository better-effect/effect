---
'@better-effect/lint': patch
---

`no-nonexhaustive-switch` is now an error in the `recommended` preset: a tag switch without an exhaustive default fails instead of warning. Fix it with `default: return x satisfies never;`.
