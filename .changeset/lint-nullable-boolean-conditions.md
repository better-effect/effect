---
'@better-effect/lint': patch
---

`strict-type-checked` now accepts a boolean that can also be undefined or null in a condition, so `if (options.quiet)` passes for `quiet?: boolean`. An explicit comparison such as `options.quiet === true` stays valid.
