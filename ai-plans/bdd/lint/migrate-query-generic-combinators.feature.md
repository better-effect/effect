# Feature: the op spec of a converted resource states the exact errors and deps of generic core combinators (T-1340)

Source: T-1338 follow-up. Mirrored verbatim in `packages/lint/test/rules/migrate-resources-generic-combinators.spec.ts` (header) and the real-codemod spec `packages/cli/test/codemod-op-spec-combinators.spec.ts`, which type-checks the migrated file against a consumer file.

Rule: the query of a call is an op type built from the query `q` of its inner op(s) when the H7 signature allows it:
- `settle(x)`: no typed failures, deps of `x`.
- `timeout(x, ms)`: failures of `x` plus `Timeout`, deps of `x`.
- `provide(x, deps)`: failures of `x`, deps of `x` without the provided keys (object literal keys, or `keyof typeof deps`).
- `all`, `race`, `any` over an array or object literal: union of the member failures, intersection of the member deps.
- `map`, `tap`, `shield`: the query of `x` (T-1338), also through nesting.
Every other shape falls back (`fallbackResourceShape`, text unchanged): `recover`, `timeout` with options, `provide` with a spread or computed key, `all`/`race`/`any` over anything but a literal or over an empty/spread literal, a combinator without an op argument.
A callee is a core combinator when it is bound to an import of `@better-effect/core` (alias or namespace member); a name bound to anything else (own function, other import) is an ordinary call and keeps `ReturnType<typeof f>`; an unbound name keeps the by-name reading (its import may arrive in a later pass).

Scenario (valid): `ensuring(settle(x), cleanup)`, `timeout(x, 100)`, `provide(x, { a: 1 })`, `provide(x, extra)`, `all([a, b])`, `all({ k: a })`, `race([a, b])`, `any([a, b])`, nested `map(timeout(x, 5), f)` and an aliased or namespace import of the combinator each get the exact spec.
Scenario (invalid): `recover(x, handlers)`, `timeout(x, 5, options)`, `provide(x, { ...rest })`, `provide(x, { [k]: 1 })`, `all(ops)`, `all([])`, `race([...xs])`: `fallbackResourceShape`, text unchanged.
Scenario (exceptional): `settle()` with no argument and `all([() => 1])` (arrow member): `fallbackResourceShape`; a user function named `map` (own declaration or import from another module) gets `ReturnType<typeof map>`, not the spec of its first argument.
Scenario (real codemod): the migrated file type-checks against a consumer that annotates each op with its exact errors and deps; a second run changes nothing; a fallback site keeps its text.

Unit tests are generated from this BDD description.
