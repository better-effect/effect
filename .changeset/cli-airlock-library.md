---
'@better-effect/cli': patch
---

`upgrade` puts generated airlocks into one workspace library in a monorepo, and adds it to each app. `init` prints the chosen folder.

`parseCheckArgs` now returns a `Result`: read `kind`, `value` and `error` in place of `ok`, `options` and `message`.
