# Feature: the op spec of a converted resource never reads the type of a generic combinator (T-1338)

Source: T-1332 / PR #143 (router `src/cli/aws-secrets.ts` `write` member). Mirrored verbatim in `packages/lint/test/rules/migrate-resources-generic-call.spec.ts` (header) and the real-codemod spec `packages/cli/test/codemod-op-spec-generic-call.spec.ts`, which type-checks the migrated file.

Cause: `queryOf` (`packages/lint/src/rules/migrate-combinators/suggest.ts`) turned a call `f(...)` into `ReturnType<typeof f>`. For a GENERIC combinator (`map`, `tap`, `mapError`, `orElse`) that is the return type with its type arguments erased (`Op<unknown, unknown, {}>`), so the spec said `errors: ... | ErrorOf<ReturnType<typeof map>>` (unknown) and tsc reported a mismatch at every consumer that expected the real error type.

Rule: a call of `map`, `tap` or `shield` keeps the errors and deps of its first (op) argument, so its query is the query of that argument (`ReturnType<typeof inner>` for `map(inner(x), f)`, `typeof inner` for `map(inner, f)`; nested calls recurse). A call of `mapError` or `orElse` changes the error type, so no honest query exists: the site falls back (`fallbackResourceShape`) and keeps its text, never a wrong spec. A call of any other function keeps `ReturnType<typeof f>`.

Scenario (valid): `acquireUseRelease(open, (d) => map(inner(d), f), release)` gets `ErrorOf<ReturnType<typeof inner>>` and `Deps<ReturnType<typeof inner>>`; `tap` and nested `map(tap(...))` do the same; `ensuring(map(x, f), cleanup)` gets `typeof x`.
Scenario (invalid): the use body is `mapError(inner(d), f)` or `orElse(inner(d), g)`: `fallbackResourceShape`, text unchanged.
Scenario (exceptional): `map` with no argument or with an arrow as its first argument: `fallbackResourceShape`.
Scenario (real codemod): the migrated file type-checks against a consumer that expects the inner op's error type; a second run changes nothing.

Unit tests are generated from this BDD description.
