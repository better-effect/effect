---
'@better-effect/cli': patch
---

The `init` stage of `upgrade` writes the Kysely and Drizzle transaction recipe airlocks, including the shared `airlocks/transaction-guard.ts`, to the airlock location of the project and keeps files that exist.
