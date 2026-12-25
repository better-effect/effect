---
'@better-effect/sql-pg': minor
'@better-effect/cli': minor
---

Add `@better-effect/sql-pg`: eight typed database failure classes and `toDatabaseFailure`, which maps a thrown driver value to one of them. The CLI writes `airlocks/sql-failures.ts` from the source files of this package, and the generated type `DatabaseFailureJson` is now `DatabaseFailureJSON`.
