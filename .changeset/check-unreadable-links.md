---
'@better-effect/cli': patch
---

`check` and `check --fix` no longer end with an internal error when a source folder holds a dangling symlink or a symlink loop. The report names the link as a `CK-01` finding.
