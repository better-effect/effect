---
'@better-effect/cli': patch
'@better-effect/sql-pg': patch
---

`upgrade` can generate `airlocks/mssql.ts`, and `toDatabaseFailure` classifies the SQL Server errors of the tedious driver. It reads each field of the thrown value once. A lost connection whose `commitSent` option cannot be read is `CommitOutcomeUnknown`. `GeneratedModuleId` gains the id.
