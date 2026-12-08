---
'@better-effect/lint': patch
---

`no-name-class-mismatch` also checks a `NamedError` base that a `const` holds. It reports the class when its name differs from the name string, and it offers a rename only when one class uses the `const`.
