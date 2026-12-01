# Feature: core `all(xs.map(f))` with a path callback declares the same op spec entries as `Effect.forEach(xs, f)` (T-1382)

Source: gap found by T-1370 (router run 5). Since T-1370, `Effect.forEach(xs, deliver)` and `Effect.forEach(xs, svc.deliver)` get an op spec entry built from `ReturnType<typeof deliver>`, but the core form those calls become, `all(xs.map(deliver))`, gets none: `queryOf` read only an arrow callback (`xs.map((x) => deliver(x))`). Mirrored in `packages/lint/test/rules/migrate-gen-all-map-path-callback.spec.ts` (migrate-gen alone, both hosts), the real-codemod spec `packages/cli/test/codemod-op-spec-all-map-path-callback.spec.ts` (multi-pass codemod, tsc against a consumer, second run, repair stage) and the updated pins of the T-1365 characterization (`packages/lint/test/rules/residual-complexity-characterization.spec.ts`).

Rule: `all`/`race`/`any` over `xs.map(f)` reads the members the same way `Effect.forEach(xs, f)` reads them:
- An arrow callback with an expression body is read from its body (unchanged).
- A callback given as a path (`f`, `svc.deliver`) that is not a core combinator and not an `effect` member is read as `ReturnType<typeof f>`, so the entries are `ErrorOf<q>` and `Deps<q>` of `q = Op<unknown, ErrorOf<ReturnType<typeof f>>, Deps<ReturnType<typeof f>>>`.
- Any other callback (a call, a computed member, a core combinator such as `settle`, an `effect` member such as `Effect.succeed`, a spread, a second `map` argument, a computed `['map']`) gives no query: no entry, and the spec never names `typeof settle` or `typeof Effect.succeed`.
- The same reading feeds `callSpecOf`, so the repair stage writes the same entry for an already migrated `use(all(xs.map(f)))`.

Scenario (valid): `yield* all(xs.map(deliver))` gives `errors: ErrorOf<Op<unknown, ErrorOf<ReturnType<typeof deliver>>, Deps<ReturnType<typeof deliver>>>>` and the matching `deps` entry, the same as `yield* Effect.forEach(xs, deliver)`.
Scenario (valid): `yield* all(xs.map(svc.deliver), { concurrency: 'unbounded' })` gives the entries of `ReturnType<typeof svc.deliver>`, the same as `yield* Effect.forEach(xs, svc.deliver, { concurrency: 'unbounded' })`.
Scenario (valid): `yield* any(xs.map(deliver))` gives the same entries as `all`.
Scenario (invalid): a callback that is a core combinator (`all(xs.map(settle))`) has no entry and the spec names no `typeof settle`.
Scenario (invalid): a callback that is an `effect` member (`all(xs.map(Effect.succeed))`) has no entry and the spec names no `typeof Effect.succeed`.
Scenario (invalid): a call (`xs.map(make())`), a computed member (`xs.map(svc['deliver'])`) or a second `map` argument (`xs.map(deliver, self)`) has no entry.
Scenario (exceptional): `settle(all(xs.map(deliver)))` reads the inner mapped `all`: the entries of `Op<unknown, never, Deps<Op<unknown, ErrorOf<ReturnType<typeof deliver>>, Deps<ReturnType<typeof deliver>>>>>`.
Scenario (exceptional): `race(xs.map(deliver), extra)` (a second argument `race` does not take) has no entry.
Scenario (characterization, T-1365 pins): `queryOf` of `all(xs.map(f))` is `Op<unknown, ErrorOf<ReturnType<typeof f>>, Deps<ReturnType<typeof f>>>` (no longer in the "no query" list).
Scenario (real codemod, multi-pass): an `Effect.gen` generator yielding `all(targets.map(deliver), { concurrency: 'unbounded' })`, an `Effect.fn` generator yielding `all(targets.map(svc.deliver))` and an `Effect.gen` generator yielding `Effect.forEach(targets, svc.deliver)` migrate with no error; the last two get the same spec text; the text names no `typeof all`; a consumer that compares the errors and deps of each op with the exact expected types in both directions type-checks; the repair stage then runs no round; a second codemod run changes nothing.
Scenario (repair): an already migrated `op('fan_out')(async ({ use }) => use(all(targets.map(deliver))))` with no spec gets the mapped query entries from the repair stage, which ends clean (exit 0, no `typeof all`).

Unit tests are generated from this BDD description.
