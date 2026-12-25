---
'@better-effect/cli': patch
---

The generated `transaction(body)` of `airlocks/kysely.ts` and `airlocks/drizzle.ts` runs the whole body again, in a new transaction, after a `Deadlock` or a `SerializationFailure`: at most 3 extra tries, with a random wait before each. A transaction inside a transaction leaves the retry to the outer one.

Breaking: the body must be marked, `transaction(idempotent(body))`. An unmarked body no longer compiles. An airlock file that the app already has is not rewritten.
