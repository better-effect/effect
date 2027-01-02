---
'@better-effect/cli': patch
---

The `init` stage of `upgrade` writes the recipe airlocks for pg, mysql2, better-sqlite3 and @libsql/client to the airlock location of the project, and keeps files that exist. The report lists each file that `init` writes as a new file. A custom `UpgradeStages.init` gets the import style and returns `airlocks` and `changedFiles`. `upgrade` stops when it cannot read the `package.json` of an app that needs the airlock library.
