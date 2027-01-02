---
'@better-effect/cli': patch
---

The generated `transaction` of `airlocks/kysely.ts` and `airlocks/drizzle.ts` gets a second form that runs the body once: `transaction(body, { retryOnError: false })`. This form needs no `idempotent` mark, and it wins over the mark. An airlock file that the app already has is not rewritten.
