# Feature: migrate-resources converts acquireUseRelease whose use function has a block body (T-1332)

Source: router upgrade run 2 (T-852), `src/cli/aws-secrets.ts` `write` member of `Layer.succeed(OperatorSecrets, ...)`. Mirrored verbatim as scenarios in `packages/lint/test/rules/migrate-resources.spec.ts` (header), the real-codemod spec `packages/cli/test/codemod-acquire-use-release-expr.spec.ts` and the parity fixture `tools/fixtures/lint-parity/migrate/{src,expected,findings}/resources-block.*`.

Cause: the rule rejected a `use` function with a block body (`fallbackResourceShape`). The expression form itself was supported. The unconverted call then made the surrounding `Layer.succeed` a nested-argument fallback that no later pass could clear.

Scenario (valid): block body with statements and one final `return <effect>` becomes `await using x = await use(resource(...))`, the statements with `x.value`, `return await use(<effect>)`; a service member gets an op named after its key.
Scenario (invalid/exceptional): early return, no final `return <effect>`, nested rebinding of the resource name: `fallbackResourceShape`, text unchanged.
Scenario (idempotent): a second codemod run changes nothing.

Unit tests are generated from this BDD description.
