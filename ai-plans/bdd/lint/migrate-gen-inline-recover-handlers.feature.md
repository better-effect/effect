# Feature: a `recover` / catchTags operand declares the errors and deps of its inline-arrow handlers (T-1389)

Source: follow-up of T-1383 (router `src/handler.ts:129`, `fanOut(event, startedAt).pipe(Effect.catchTags({ A: (e) => ... }))`). Mirrored in `packages/lint/test/rules/migrate-gen-inline-recover-handlers.spec.ts` (migrate-gen alone, both hosts) and the real-codemod spec `packages/cli/test/codemod-op-spec-inline-recover-handlers.spec.ts` (multi-pass codemod, tsc against a consumer, second run, repair stage).

Rule: an inline arrow handler has no name to put in a `typeof`, but its expression body is what it returns. The query of that body (the one `queryOf` gives any operand) stands for the handler, exactly as `ReturnType<typeof onBoom>` stands for a named handler, when it can be written at the op spec:
- every name the query reads with `typeof` is a top-level declaration or import of the module, where the arrow stands: no function around the arrow (the arrow itself, the generator, any outer function) declares it anywhere inside, and no block, loop or catch clause between the arrow and the program declares it;
- the arrow is not `async` and has an expression body.
- Then the recover gets core's `Recovered` entries as in T-1383: `Exclude<ErrorOf<q>, { readonly name: tags }> | ErrorOf<h>...` and `Deps<q> & ReturnedDeps<h>...`, with `h` the body query.
- Otherwise (a parameter of the arrow, a local of the generator body, a shadowed import, an undeclared name, a block body, an async arrow, an `effect` member call, a plain value) the recover keeps the fallback: `Deps<q>` and no errors entry. The spec never names a name that is out of scope there. The repair stage then adds the error tags tsc reports; a dep that only the out-of-scope local brings stays a tsc diagnostic (`use: dep not declared: <key>`), because the diagnostic names the key but not its type.
- Without parent links to the program (the repair stage's own view of a `use` argument) nothing is proven, so the handler is not read there either.

Scenario (valid): `yield* recover(fanOut(e), { Boom: (b) => onBoom(b), Missing: () => lookup('k') })` gives `errors: Exclude<ErrorOf<ReturnType<typeof fanOut>>, { readonly name: 'Boom' | 'Missing' }> | ErrorOf<ReturnType<typeof onBoom>> | ErrorOf<ReturnType<typeof lookup>>` and `deps: Deps<ReturnType<typeof fanOut>> & ReturnedDeps<ReturnType<typeof onBoom>> & ReturnedDeps<ReturnType<typeof lookup>>`.
Scenario (valid): `Effect.catchTags(fanOut(e), { Boom: (b) => onBoom(b) })` and `Effect.catchTag(fanOut(e), 'Boom', (b) => onBoom(b))` give the same entries for the one handler.
Scenario (valid): a named handler next to an inline arrow over an imported object's member (`{ Boom: onBoom, Missing: () => store.lookup('k') }`) reads both.
Scenario (valid): an arrow whose body is a core combinator (`() => settle(lookup('k'))`) is read as the op type of that combinator.
Scenario (valid): an arrow calling a function the module declares at its top (`const retry = ...`) is read.
Scenario (invalid): an arrow calling a member of its own parameter (`(b) => b.retry()`) keeps `deps: Deps<ReturnType<typeof fanOut>>` only.
Scenario (invalid): an arrow parameter that shadows an imported name (`(lookup) => lookup('k')`) keeps the operand deps only.
Scenario (invalid): an arrow calling a local of the generator body (`const again = ...; ... { Missing: () => again() }`) keeps the operand deps only, and no spec entry names `again`.
Scenario (invalid): an imported name shadowed by a local of a block around the recover keeps the operand deps only.
Scenario (invalid): a block-bodied arrow, an async arrow and an arrow calling a name the module neither declares nor imports each keep the operand deps only.
Scenario (exceptional): an arrow returning an `effect` member call (`() => Effect.succeed(1)`) is not read (the T-1370 pins stay as they are).
Scenario (exceptional): `settle(recover(fanOut(e), { Missing: () => lookup('k') }))` reads the recover as an op type inside the settle.
Scenario (real codemod, multi-pass, valid): `Effect.fn` / `Effect.gen` generators yielding `fanOut(e).pipe(Effect.catchTags({ Boom: (b) => onBoom(b), Missing: () => lookup('fallback') }))`, `fanOut(e).pipe(Effect.catchTag('Boom', (b) => onBoom(b)))` and core `recover(fanOut(e), { Missing: () => lookup('fallback') })` migrate with no error; the text names no `typeof recover`; a consumer that compares the errors and deps of each op with the exact expected types in both directions type-checks; a second codemod run changes nothing; the repair stage then runs no round.
Scenario (real codemod, invalid): two generators whose catchTags handler calls `again`, a local arrow over `lookup`, migrate with no error and never name `typeof again`; tsc reports only undeclared errors and deps of `use` and the consumer pins, never an unknown name.
Scenario (repair stage, exceptional): repair adds the error tags, never names `typeof again`; `covered` (which also yields `lookup`, so its deps already hold `store`) type-checks against its pins; the only diagnostic left is `use: dep not declared: store` in `uncovered`.

Unit tests are generated from this BDD description.
