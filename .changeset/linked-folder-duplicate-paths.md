---
'@better-effect/cli': patch
---

`check` names duplicated code by its path in the project when the caller passes a working folder that is a symbolic link. A file outside the project keeps its absolute path.
