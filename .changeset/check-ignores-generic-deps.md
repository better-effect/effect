---
'@better-effect/cli': patch
---

`better-effect check` no longer reports a dep-name conflict for a generic `deps` type parameter, so the generated Kysely and Drizzle transaction files pass the check.
