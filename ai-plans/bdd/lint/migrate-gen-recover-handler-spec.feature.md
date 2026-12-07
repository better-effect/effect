# Feature: a `recover` / catchTags operand declares the errors and deps of its named handlers (T-1383)

Source: follow-up of T-1362 and T-1370 (router `src/handler.ts:129`, `fanOut(event, startedAt).pipe(Effect.catchTags({...}))`). Mirrored in `packages/lint/test/rules/migrate-gen-recover-handlers.spec.ts` (migrate-gen alone, both hosts) and the real-codemod spec `packages/cli/test/codemod-op-spec-recover-handlers.spec.ts` (multi-pass codemod, tsc against a consumer, second run, repair stage).

Rule: `recover(op, handlers)`, `Effect.catchTags(op, handlers)` and `Effect.catchTag(op, 'Tag', handler)` give what core's `Recovered` type gives, spelled with names the codemod imports:
- errors: `Exclude<ErrorOf<q>, { readonly name: 'A' | 'B' }>` (the operand's errors minus the recovered tags), then `ErrorOf<ReturnType<typeof h>>` for each handler `h`, in source order;
- deps: `Deps<q>`, then `ReturnedDeps<ReturnType<typeof h>>` for each handler (a handler may return a plain value, whose deps are `{}`);
- `q` is the query of the operand, the same one `queryOf` gives any other operand.
- A handler is read only when it is a path (`onBoom`, `handlers.onBoom`) under a plain or string-literal key, and the path is not a core combinator or an `effect` member. Anything else (an inline arrow or function, a method, a computed or spread entry, an empty or non-literal handler object, a non-literal tag of `catchTag`) keeps the earlier answer: `Deps<q>` and no errors entry, so the repair stage can add what tsc reports. No entry names `typeof recover`.
- `queryOf` reads the same recover as the op type `Op<unknown, errors, deps>`, so a recover inside another combinator is read through.

Scenario (valid): `yield* recover(fanOut(e), { Boom: onBoom, Missing: onMissing })` gives `errors: Exclude<ErrorOf<ReturnType<typeof fanOut>>, { readonly name: 'Boom' | 'Missing' }> | ErrorOf<ReturnType<typeof onBoom>> | ErrorOf<ReturnType<typeof onMissing>>` and `deps: Deps<ReturnType<typeof fanOut>> & ReturnedDeps<ReturnType<typeof onBoom>> & ReturnedDeps<ReturnType<typeof onMissing>>`.
Scenario (valid): `yield* Effect.catchTags(fanOut(e), { Boom: onBoom })` and `yield* Effect.catchTag(fanOut(e), 'Boom', onBoom)` give the same entries for the one handler.
Scenario (valid): a member-path handler under a string-literal key (`{ 'Boom': handlers.boom }`) is read as `ReturnType<typeof handlers.boom>`.
Scenario (invalid): a handler object with an inline arrow next to a named handler gives `deps: Deps<ReturnType<typeof fanOut>>` and no errors entry.
Scenario (invalid): a computed key, a spread entry, a method, an empty handler object and a non-literal `catchTag` tag each give `deps: Deps<ReturnType<typeof fanOut>>` and no errors entry.
Scenario (exceptional): an operand without a query (`recover(make()(), { Boom: onBoom })`) gives no entry.
Scenario (exceptional): a handler that is an `effect` member (`{ Boom: Effect.succeed }`) is not read: `deps: Deps<ReturnType<typeof fanOut>>` only.
Scenario (exceptional): `settle(recover(fanOut(e), { Boom: onBoom }))` reads the recover as an op type inside the settle.
Scenario (real codemod, multi-pass): `Effect.fn` / `Effect.gen` generators yielding `fanOut(e).pipe(Effect.catchTags({ Boom: onBoom, Missing: onMissing }))`, `fanOut(e).pipe(Effect.catchTag('Boom', onBoom))` and core `recover(fanOut(e), { Missing: onMissing })`, where `onBoom` fails with a new `Other` and `onMissing` uses an op with its own error and deps, migrate with no error; the text names no `typeof recover`; a consumer that compares the errors and deps of each op with the exact expected types in both directions type-checks; a second codemod run changes nothing; the repair stage then runs no round.

Unit tests are generated from this BDD description.
