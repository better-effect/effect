# Feature: migrate-run builds a factory map that is handed to provide (T-1361)

Specs: `packages/lint/test/rules/migrate-run-provide-factory.spec.ts`, `packages/cli/test/codemod-provide-factory-map.spec.ts`. Unit tests are generated from this description.

Router evidence (T-852 run 4, read only): `ensure-endpoint.ts:136` holds `provide(ensureRouterEndpoint(...), { ...stripeLayer(apiKey), ...awsSecretsLayer })` and `test/aws-secrets.test.ts:27` holds `provide(op, awsSecretsLayer)`. Both values are factory maps (`{ stripe: () => ... }`), but `provide` takes built deps, so tsc says TS2345 and the op reads a function as its service (`secrets.write is not a function`). The map has to be built with `wire` first. The rule knows a map when it is a literal, a constant or a function of the file, or a name the CLI hints (an import whose exporting module holds a factory map after the earlier passes).

```gherkin
@rule:migrate-run @fix:auto @T-1361
Scenario: a literal factory map given to provide is built with wire
  Given `export const r = provide(p, { store: () => impl });`
  When the rule runs with --fix
  Then the call becomes `op<{ errors: ErrorOf<typeof p>; deps: Omit<Deps<typeof p>, 'store'> }>('sample_L1')(async ({ use }) => use(provide(p, await use(wire({ store: () => impl }, { retryFailedBuild: false }).deps))))`
```

```gherkin
@rule:migrate-run @fix:auto @T-1361
Scenario: spreads of a local factory function and of a hinted import are built with wire
  Given the option `{ factoryMapImports: ['secrets'] }`, a local `stripeLayer` whose result is a factory map and `provide(p, { ...stripeLayer(key), ...secrets })`
  When the rule runs with --fix
  Then the whole map is the argument of `wire(..., { retryFailedBuild: false })` inside the wrapper
```

```gherkin
@rule:migrate-run @fix:auto @T-1361
Scenario: a hinted import or a constant factory map given to provide is built with wire
  Given the option `{ factoryMapImports: ['secrets'] }` and `provide(p, secrets)`, or a constant `flaky = { store: () => impl }` and `provide(p, flaky)`
  When the rule runs with --fix
  Then the name is the argument of `wire` in the wrapper
```

```gherkin
@rule:migrate-run @fix:auto @T-1361
Scenario: a literal factory map given to run as deps is built in the wrapper
  Given `run(p, { store: () => impl })`
  When the rule runs with --fix
  Then the wrapper builds `wire({ store: () => impl }, { retryFailedBuild: false }).deps` in place
```

```gherkin
@rule:migrate-run @T-1361
Scenario: plain deps and unknown values are left alone (exceptional)
  Given `provide(p, { name: 'x' })`, `provide(p, base)`, `provide(p, { ...base, store: () => impl })` and `provide(p, secrets)` without the option
  When the rule runs
  Then it reports nothing
```

```gherkin
@rule:migrate-run @T-1361
Scenario: an already built map is left alone (idempotent)
  Given `provide(p, await use(wire(flaky, { retryFailedBuild: false }).deps))`
  When the rule runs
  Then it reports nothing
```

```gherkin
@cli:codemod @T-1361 @router:src/cli/ensure-endpoint.ts:136 @router:test/aws-secrets.test.ts:27
Scenario: the migrated project type-checks and runs
  Given a service module, an adapter `export const awsSecretsLayer = Layer.succeed(Secrets, {...})`, a command that provides `Layer.mergeAll(stripeLayer(key), awsSecretsLayer)` and a test that provides `awsSecretsLayer` alone
  When the real codemod migrates all files and the result is type-checked and run under node
  Then tsc reports nothing, the command prints its result and the secrets test prints its result (no `write is not a function`)
  And a second codemod run changes nothing
```
