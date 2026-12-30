---
'@better-effect/cli': patch
---

The generated `airlocks/kysely.ts` and `airlocks/drizzle.ts` run a nested `transaction` in a savepoint, refuse a handle after its transaction ended, report a failed rollback as a defect that keeps the first error, and stop at once on an abort while the pool is busy. Breaking: `KyselyDatabase` now has the shape of `connection()` with `startTransaction()`, and the Kysely file refuses a transaction that the app started itself.
