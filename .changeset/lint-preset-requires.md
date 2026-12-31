---
'@better-effect/lint': patch
---

`filterByCompilerFlags` is new. It takes flat-config entries and the compiler flags of a project, leaves out the rules whose
flags do not fit, and lists each one with the flag. `strict` and `adopt` now hold `explicit-return-type`, and it leaves
`migrate-from-effect`. `init` and `upgrade` use the filter (#1851, #2066).
