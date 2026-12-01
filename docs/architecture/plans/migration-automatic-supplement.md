> Synced from Google Drive (master) at H12, 2026-12-01; do not edit here — edit on Drive.

# Migration from Effect - fully automatic, supplement (1 Dec late: SP-34 to SP-41)

Supplement of "Migration from Effect - fully automatic" (Drive id in G0 Index; its 8 parts are unchanged in size). Source: `phase3/migration-automatic.md`. Carries the rows that come from the late voice decisions of 1 Dec 2026 (D1 §2f, DL-126 to DL-140). General rules still apply: behaviour never changes (DL-56); every compat piece is `@deprecated` "kept for Effect behaviour; remove when no longer needed", reported and flagged (DL-121); **an option that is legitimate on its own is not marked `@deprecated`** (SP-34).

## 2.2a Special rows SP-34 to SP-41

| ID | What differs in Effect | What the codemod writes | Check |
|---|---|---|---|
| SP-34 | Formatted parse errors include the rejected input (D-32, DL-132) | `formatIssues(issues, { includeInput: true })` wherever the old code formatted a parse error, with a comment that it may expose secrets and a report entry; not `@deprecated` (DV-48) | fixture test |
| SP-35 | A validator (check function) that throws is reported as a path-less issue (D-32, DV-47) | **Accepted migration difference, no compat option:** it is a defect now. A report entry lists every schema with a custom check function that can throw | report |
| SP-36 | JSON Schema export (D-33, DL-133) | `jsonSchema(schema, { target })` with `target` written explicitly (2020-12 or draft-07). Checks it cannot express are left out by default (permissive). Whether the migration writes `strict: true` to keep Effect behaviour for such checks has not been asked: **open, Q-MIG-28** | fixture test |
| SP-37 | `Model.Class` variants and `makeRepository` (D-34, DL-134, DV-50) | Each `Model.Class` file is rewritten **in place** into plain `zod/mini` sibling schemas (`User`, `UserInsert`, `UserUpdate`, `UserJson`) with the same behaviour; each `makeRepository` becomes a generated, user-owned repository ops file beside it (`findById`, `insert`, `update`, `delete` through the SQL airlock, with tests); existing imports keep working | generated tests; type check |
| SP-38 | Error reporting metadata and runtime exit codes (D-35, DL-135, DV-49) | The `exitCode` map in process-main and the `traced` expected-errors option, generated from Effect's reporting and runtime metadata with the same behaviour; both written exhaustive with `satisfies`; the error classes carry no metadata | fixture test; type check |
| SP-39 | Concurrency of mapping over a stream with an effect (DL-131) | An explicit Effect concurrency is copied into `map(fn, { concurrency })`; where the old call had none, the default concurrency 1 matches | fixture test |
| SP-40 | Call shape of ops (D-36, DL-136) | Generated code and tests call an op with one object, `op({ deps, signal })`, or `op()` without deps; `eject` writes `({ deps, signal })`; the code the codemod writes uses meaningful names for every argument and parameter (DL-138), for example `scope(async (group) => …)` | type check; lint `id-length` in the polish loop |
| SP-41 | Hono, Fastify and oRPC integrations (D-63, DL-129, DL-130) | Nothing is published as a package: `init` generates the matching user-owned recipe file into the airlocks folder (`airlocks/react.ts` for the React hook when TanStack Query is not installed); `better-effect check` reports drift from the latest template and never overwrites | recipe tests on CI |

## 2.2b Open

- **Q-MIG-28 (raised by the text pass H12, not by the user):** does the migration write `strict: true` on `jsonSchema` for schemas with a check it cannot express, to keep what Effect's export did? Recommended: ask after the Effect source is read for what its export does with such checks.

## Best practices and caveats (to discuss)

- SP-35 is an accepted loss of parity. Source type: own design rule (D-32 closed as a migration difference). Caveat: the report entry is the only trace; show it first in the polish loop.
- SP-37 rewrites files in place. Source type: own design rule (DL-134). Caveat: imports keep working only because the sibling schemas keep the old names; a rename later needs its own pass.
- This doc is a supplement of "Migration from Effect - fully automatic" (DL-64: target 30 kB, hard limit 40 kB). Source type: own design rule.
