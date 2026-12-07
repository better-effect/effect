# Feature: full codemod converts the router aws-secrets adapter whose use and release were rewritten in an earlier pass (T-1352)

Source: router upgrade run 3 (T-852), `src/cli/aws-secrets.ts` (`write` member of `Layer.succeed(OperatorSecrets, ...)`). Spec: `packages/cli/test/codemod-aws-secrets-full.spec.ts` (two files, every migrate rule, several passes).

Cause: T-1332 checked the verbatim file with the codemod, but its spec used a reduced shape whose `use` returned a plain call. In the real file the `use` returns `local(...).pipe(Effect.andThen(...), Effect.asVoid)`; the combinator rules rewrite that to `map(op<...>('name')(async ...), () => undefined)` in pass 1, and in pass 2 `migrate-resources` could not read a type query of an `op<Spec>('name')(...)` call (`queryOf` returned undefined for a call whose callee is a call), so it reported `fallbackResourceShape` and `Layer.succeed` stayed `pendingInner` forever.

Scenario (valid): the adapter becomes an op with `await using directory = await useOp(resource(...))`, no residual, no `Layer.succeed`.
Scenario (idempotent): a second run changes nothing.
Scenario (exceptional): a `use` returning a conditional of two effects stays `Effect.acquireUseRelease`.

Unit tests are generated from this BDD description.
