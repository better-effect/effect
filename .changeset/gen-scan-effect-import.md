---
'@better-effect/cli': patch
---

The codemod now reads the Effect import of a callee, so a call on an aliased Effect import makes the caller wait and an `Effect` type of another module does not.
