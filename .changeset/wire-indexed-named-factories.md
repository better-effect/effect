---
'@better-effect/wire': patch
---

The input check in `wire` and in `BadInputs` now also sees a named factory behind a string index signature.
Breaking: that factory is refused when it reads a missing dependency or a dependency of the wrong type, and `BadInputs` names its key.
