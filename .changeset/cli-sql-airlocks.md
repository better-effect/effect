---
'@better-effect/cli': patch
---

`upgrade` can generate four SQL modules: `airlocks/sql-failures.ts`, `airlocks/pg.ts`, `airlocks/mysql.ts` and `airlocks/sqlite.ts`. `GeneratedModuleId` gains their ids. The doc comments of `generate.ts` and `types.ts` are removed, so the API report only gains `(undocumented)` markers.
