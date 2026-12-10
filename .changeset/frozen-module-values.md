---
'@better-effect/kernel': patch
'@better-effect/schema': patch
---

A codec carries its encoder in an owner-checked property, so a copy or a proxy of a codec has no encoder. An ending sink and a default timeout message belong to the one object that has them. A report to a context that a proxy has wrapped reaches the sink installed last.
