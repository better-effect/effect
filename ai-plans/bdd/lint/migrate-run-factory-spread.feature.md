# Feature: migrate-run builds a factory map that is made of literal spreads (T-1351)

Specs: `packages/lint/test/rules/migrate-run-factory-spread.spec.ts`, `packages/cli/test/codemod-factory-spread-run.spec.ts`. Unit tests are generated from this description.

Router evidence (T-852 run 3, read only): the migrated test harness holds `const layer = { stripeEndpoints: (): StripeEndpoints => ({...}), operatorSecrets: ..., ...{ log: () => logger } }` and runs `runOp(ensureRouterEndpoint(...), layer)`. The spread of an object literal made the rule not see a factory map, so the factory map itself was handed to `run` as deps. `deps.stripeEndpoints` is then a function, `stripe.list` is `undefined` and `use(stripe.list)` throws `target is not a function`. The service member shape itself (`list: Op<...>` read as `use(stripe.list)`) is right: a member of a service is an op value, only the container was not built.

```gherkin
@rule:migrate-run @fix:auto @T-1351
Scenario: a factory map with a spread of a literal factory map is built with wire
  Given `const flaky = { store: () => impl, ...{ log: () => logger } }` and `export const r = await run(p, flaky);`
  When the rule runs with --fix
  Then the wiring `const flakyWiring = wire(flaky, { retryFailedBuild: false });` is written before the run and the wrapper reads `flakyWiring.deps`
```

```gherkin
@rule:migrate-run @fix:auto @T-1351
Scenario: the same map in a run inside a function is built in the wrapper
  Given the same map and `return await run(p, flaky);` inside a function
  When the rule runs with --fix
  Then the wrapper builds `wire(flaky, { retryFailedBuild: false }).deps` in place
```

```gherkin
@rule:migrate-run @T-1351
Scenario: a map that spreads an unknown value is left alone (exceptional)
  Given `const flaky = { store: () => impl, ...base }` and `run(p, flaky)`
  When the rule runs
  Then it reports nothing
```

```gherkin
@rule:migrate-run @T-1351
Scenario: a spread of a literal that holds a plain value is left alone (exceptional)
  Given `const deps = { store: () => impl, ...{ name: 'x' } }` and `run(p, deps)`
  When the rule runs
  Then it reports nothing
```

```gherkin
@rule:migrate-run @T-1351
Scenario: an already migrated run is left alone (idempotent)
  Given the output of the first scenario
  When the rule runs again
  Then it reports nothing
```

```gherkin
@cli:codemod @T-1351 @router:test/endpoint.test.ts:62
Scenario: the migrated code runs and the member op is called
  Given a service with a member `list: Effect.Effect<...>`, an op that does `yield* feed.list`, and a harness that provides a layer merged with a logger layer
  When the real codemod migrates both files and the migrated harness runs under node
  Then the run prints the listed items (no `target is not a function`)
  And a second codemod run changes nothing
```
