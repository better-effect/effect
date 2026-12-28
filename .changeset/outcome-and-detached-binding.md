---
'@better-effect/lint': patch
---

`no-detached-work` and `no-ignored-outcome` decide a core call by the binding a name resolves to, so a shadowed `use`, `run`, `settle` or builder is no longer claimed. `no-ignored-outcome` now claims `core.run` and `core.settle` of a namespace import, and `no-detached-work` claims `ctx?.use` in a timer callback.
