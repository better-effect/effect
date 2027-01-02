---
'@better-effect/lint': patch
---

`no-detached-work` decides a timer callback by the binding of the timer name, so a parameter, a local definition or an import from another module with the name of a timer is no longer claimed.
