---
'@better-effect/wire': patch
---

FactoryContext reads fail and use from a declared class method, so wire.ts needs no method signature. The type stays the same for callers.
