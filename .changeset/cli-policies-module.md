---
'@better-effect/cli': patch
---

`upgrade` writes `src/policies.ts` once, or `policies.ts` in the shared airlock library of a workspace. It holds the `network` and `database` retry entries. An existing file is never changed, and the report names a written one in `generated.policies`.
Generated outbound airlocks import their entry from this file. With the kit import style they import from `@better-effect/kit/core`.
`repairLoop` and `compose` take the path of the policies file and never rewrite it.
