---
'@better-effect/lint': patch
---

`RuleName` gains `'transient-flag'`. The new rule reports an airlock `classify` class that does not declare `transient`. The recommended, strict and migrate-from-effect presets include it at error. Code with an undeclared airlock failure class starts failing that rule.

Breaking: classes an airlock `classify` can return must declare `readonly transient = true` or `readonly transient = false`.
