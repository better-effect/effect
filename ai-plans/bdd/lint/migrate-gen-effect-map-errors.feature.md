# Feature: `Effect.map(op, f)` and `Effect.as(op, v)` declare the errors and deps of their operand (T-1417)

Source: found by T-1403 (a fallible `pipe(job, Effect.map(f))` ended as `await use(map(job, f))` with no `errors` entry, so tsc said `use: error not declared`). Mirrored in `packages/lint/test/rules/migrate-gen-effect-map-errors.spec.ts` (migrate-gen alone, both hosts) and the real-codemod spec `packages/cli/test/codemod-gen-effect-map-errors.spec.ts` (multi-pass codemod, tsc, second run, repair stage).

Rule: a mapping keeps the failure and the needs of the op it maps, because Effect's `map` treats a throw in the mapper as a defect and never as a failure. So the data-first Effect forms `Effect.map(op, f)` and `Effect.as(op, value)` (two arguments) get the entries of `op`: `errors: ErrorOf<q>`, `deps: Deps<q>`, where `q` is the query of the operand, the same one any other operand gets. Nested forms read through (`Effect.map(Effect.map(op, f), g)`, an arrow callback `(t) => Effect.map(lookup(t), f)` inside `forEach`).
- `Effect.tap(op, f)` is not read: its callback may return an effect that adds errors and deps of its own, so it keeps no entry.
- Scope (T-1395): a query that names a body local, a callback parameter or a shadowed import is never written; the call keeps no entry and repair adds what tsc reports.
- A map over a cache construction (T-1399) and a map over an operand without a query keep their earlier answer.

Scenario (valid): `yield* Effect.map(lookup('k'), (x) => x + 1)` gives `errors: ErrorOf<ReturnType<typeof lookup>>` and `deps: Deps<ReturnType<typeof lookup>>`.
Scenario (valid): `yield* Effect.as(lookup('k'), 1)` and a path operand `yield* Effect.map(job, f)` give the entries of the operand.
Scenario (valid): a two-step `Effect.map(Effect.map(lookup('k'), f), g)` gives the entries of `lookup`.
Scenario (valid): `Effect.map(Effect.forEach(xs, deliver), f)` reads through the forEach and gives its entries.
Scenario (valid): `Effect.forEach(xs, (t) => Effect.map(lookup(t), f))` over an imported `lookup` gives the entries of `lookup`.
Scenario (invalid): `Effect.map(job, f)` with a body-local `job` gives no entry.
Scenario (invalid): `Effect.map(lookup('k'), f)` with a body-local `lookup` that shadows the import gives no entry.
Scenario (invalid): `Effect.forEach(xs, (x) => Effect.map(x.load(), f))` over a callback parameter gives no entry.
Scenario (invalid): `Effect.tap(lookup('k'), log)` gives no entry.
Scenario (exceptional): a data-first call with one argument (`Effect.map(f)`) never writes `typeof f`; it gives no entry.
Scenario (exceptional): `Effect.map(Effect.succeed(1), f)` (an operand with no query) gives no entry.
Scenario (real codemod, multi-pass): generators yielding `Effect.map(lookup('k'), f)`, `Effect.as(lookup('k'), 1)`, `pipe(lookup('k'), Effect.map(f))`, `lookup('k').pipe(Effect.map(f))` and a two-step pipe, over an op with its own error and dep, migrate with no error; tsc reports nothing, and a consumer that compares the errors and deps of every op with the exact expected types in both directions type-checks; a second codemod run changes nothing; the repair stage then runs no round.

Unit tests are generated from this BDD description.
