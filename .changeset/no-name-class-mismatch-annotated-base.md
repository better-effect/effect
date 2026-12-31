---
'@better-effect/lint': patch
---

The rename that `no-name-class-mismatch` offers for a `const` base also changes the name string in the type annotation of the `const`. An exported `const` base is still reported, but it gets no rename, because another module can extend it.
