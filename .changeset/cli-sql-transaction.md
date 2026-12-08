---
'@better-effect/cli': patch
---

`migrate` now writes `airlocks/kysely.ts` and `airlocks/drizzle.ts` for code that imports them. Each file exports `transaction(body)`, which runs the body in one database transaction and returns its failures typed.
