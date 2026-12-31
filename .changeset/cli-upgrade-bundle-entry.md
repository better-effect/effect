---
'@better-effect/cli': patch
---

The benchmark of `upgrade` now finds the bundle entry from the `exports`, `module` and `main` fields of `package.json` and from the conventional source files. When it finds none, the migration report lists the places that it searched.
