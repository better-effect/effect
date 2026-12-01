# Feature: a generator rewritten to `use(...)` of a core combinator call declares the deps of its operands (T-1362)

Source: router run 4 (T-852), `handler.ts:84` and `:129`. Mirrored verbatim in `packages/lint/test/rules/migrate-gen-operand-deps.spec.ts` (header) and the real-codemod spec `packages/cli/test/codemod-op-spec-operand-deps.spec.ts`, which type-checks the migrated file against a consumer.

Rule: when `yield*` reads a call of a core combinator (bound to `@better-effect/core`), the spec entry is built from the query of its operand op (the same `queryOf` the combinator rules use), not from `ReturnType<typeof combinator>`, which erases the type arguments of a generic function.
- `all(xs.map((x) => f(x)), options)`: an array produced by `map` of an arrow whose body is an op call has one op type for every member: errors `ErrorOf<q>`, deps `Deps<q>`, `q` the query of the arrow body.
- `recover(op, handlers)`: the deps of `op` (`Deps<q>`); the errors of the result cannot be stated from the syntax and are left out.
- `all([a, b])` and the other shapes `queryOf` already reads keep giving their exact op type.
- A call of any other function keeps `ReturnType<typeof f>`; an own function named `all` is an ordinary call.

Scenario (valid): `yield* all(targets.map((t) => deliver(t)), { concurrency: 'unbounded' })` and `yield* recover(fanOut(e), handlers)` give a spec with `Deps<ReturnType<typeof deliver>>` and `Deps<ReturnType<typeof fanOut>>`, never `typeof all` or `typeof recover`.
Scenario (invalid): `yield* all(ops)` (an array of unknown origin) has no readable operand: the spec falls back to no entry for it and the text of the call is kept.
Scenario (exceptional): an own function `all` (declared in the file) keeps `ReturnType<typeof all>`.
Scenario (real codemod): the migrated file type-checks against a consumer that compares the deps of the op with the exact intersection in both directions; a second run changes nothing.

Unit tests are generated from this BDD description.
