# Feature: a generator whose `yield*` operand is still an Effect combinator declares the errors and deps of the op inside it (T-1370)

Source: router run 5 (T-852), `src/handler.ts:84` (`yield* Effect.forEach(selection.targets, (target) => deliverToTarget({...}), { concurrency: 'unbounded' })`) and `:129` (`yield* fanOut(event, startedAt).pipe(Effect.catchTags({...}))`). Mirrored in `packages/lint/test/rules/migrate-gen-effect-operand.spec.ts` (migrate-gen alone, both hosts) and the real-codemod spec `packages/cli/test/codemod-op-spec-effect-operand.spec.ts` (multi-pass codemod, then the repair stage, then tsc against a consumer).

Rule: the codemod converts a generator in the same pass in which other rules still rewrite its operands, so `migrate-gen` can see an operand in its Effect form. The op spec entry for such an operand is the entry the core form gets from `callSpecOf` once the other rules have rewritten it:
- `Effect.forEach(xs, (x) => f(x), options?)` (becomes `all(xs.map((x) => f(x)), options)`): `ErrorOf<q>` and `Deps<q>` of the op type of every member, `q` the query of the arrow body. A callback given as a path (`Effect.forEach(xs, f)`) is read as `ReturnType<typeof f>`.
- `Effect.catchTags(op, handlers)` and `Effect.catchTag(op, tag, handler)` (both become `recover(op, { ... })`): `Deps<q>` of `op`, no errors entry (the handlers decide the errors, as for `recover`).
- An operand that is itself an Effect form is read the same way, recursively.
- Any other Effect call keeps no entry, and a call of an Effect member never becomes `ReturnType<typeof Effect.<member>>`.
- The codemod writes the entry, so the repair stage finds nothing to add and never writes `typeof all` or `typeof recover`.

Scenario (valid): `yield* Effect.forEach(xs, (x) => deliver(x), { concurrency: 'unbounded' })` gives `errors: ErrorOf<Op<unknown, ErrorOf<ReturnType<typeof deliver>>, Deps<ReturnType<typeof deliver>>>>` and the matching `deps` entry, the same as `yield* all(xs.map((x) => deliver(x)), ...)`.
Scenario (valid): `yield* Effect.forEach(xs, deliver)` gives the same entries.
Scenario (valid): `yield* Effect.catchTags(fanOut(e), handlers)` and `yield* Effect.catchTag(fanOut(e), 'Boom', handler)` give `deps: Deps<ReturnType<typeof fanOut>>` and no errors entry.
Scenario (invalid): a block-bodied callback (`(x) => { return deliver(x); }`) has no readable op type: no entry, the call text stays.
Scenario (invalid): a callback that returns an Effect call (`(x) => Effect.succeed(x)`) has no entry and the spec names no `typeof Effect.succeed`.
Scenario (exceptional): `Effect.catchTags(Effect.forEach(xs, (x) => deliver(x)), handlers)` reads the inner forEach: `deps: Deps<Op<unknown, ErrorOf<ReturnType<typeof deliver>>, Deps<ReturnType<typeof deliver>>>>`.
Scenario (exceptional): `Effect.forEach(...items)` (a spread argument list) has no entry.
Scenario (real codemod, multi-pass): `Effect.gen` and `Effect.fn` generators that yield `Effect.forEach(targets, (t) => deliver(t), { concurrency: 'unbounded' })`, `fanOut(e).pipe(Effect.catchTags({...}))` and `fanOut(e).pipe(Effect.catchTag('Boom', ...))` migrate with no error; the text names no `typeof all` or `typeof recover`; a consumer that compares the errors and deps of each op with the exact expected types in both directions type-checks; the repair stage then runs no round and changes nothing; a second codemod run changes nothing.

Unit tests are generated from this BDD description.
