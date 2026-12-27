---
'@better-effect/kernel': patch
---

`Op` and `NamedErrorConstructor` are now type aliases of a call signature type and a construct signature type. Their signatures stay the same, so existing callers compile unchanged.
