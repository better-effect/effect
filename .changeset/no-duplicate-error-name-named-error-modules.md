---
'@better-effect/lint': patch
---

`no-duplicate-error-name` takes a new option `namedErrorModules`, a list of the modules besides core whose `NamedError` builds a failure class (DL-144, DL-231). The list is empty by default and the presets do not set it. Only the repository config sets it, so the kernel's own failure classes follow the reserved platform names too.
