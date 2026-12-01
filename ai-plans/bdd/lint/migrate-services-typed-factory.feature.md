# Feature: migrate-services keeps the service type on the factory it writes (T-1331, router upgrade T-852 run 2)

The scenarios are also in the header of `packages/lint/test/rules/migrate-services-typed-factory.spec.ts`; unit tests are generated from this description. CLI scenarios (type-check of the real codemod output): `packages/cli/test/codemod-typed-factory.spec.ts`; parity fixture: `tools/fixtures/lint-parity/migrate/{src,expected}/services-typed.ts`; shared API: `docs/architecture/specs/api-sources/wire.d.ts` (`FactoryRecord`, `Factories`).

Router evidence (T-852 run 2, read only): `Layer.sync(LifecycleTable, () => { ...; return { query: (input) => ... } })` in `src/aws.ts` and `Layer.succeed(StripeEndpoints, { create: (params) => ... })` in `src/cli/ensure-endpoint.ts` became `{ lifecycleTable: () => { ...; return { query: (input) => ... } } }`. In the old form the service type gave `input` its type; the plain map entry has no contextual type, so every parameter became an implicit any (21 tsc errors, TS7006 and TS7031).

Idea: a factory entry that builds a service from an object literal (or from a thunk that returns one) names the service as its return type, `key: (): Service => ({ ... })`. The service name is the one the layer call named, which the same rule turns into an interface or a type alias of that name. A value that already has a type of its own (a name, a call, an effect) is not annotated: nothing is lost there, and an annotation would only add churn.

```gherkin
@rule:migrate-services @fix:auto @map:Layer.succeed @T-1331 @router:src/cli/ensure-endpoint.ts:86
Scenario: Layer.succeed over an object literal types the factory
  Given `Layer.succeed(Store, { load: (id) => fetchItem(id) })`
  When the rule runs with --fix
  Then it reports `autoLayerEntry` and the factory is `store: (): Store => ({ load: (id) => fetchItem(id) })`
```

```gherkin
@rule:migrate-services @fix:auto @map:Layer.sync @T-1331 @router:src/aws.ts:23
Scenario: Layer.sync over a block thunk types the thunk
  Given `Layer.sync(Table, () => { const client = open(); return { query: (input) => client.run(input) }; })`
  When the rule runs with --fix
  Then the entry is `table: (): Table => { ... }` with the same body
```

```gherkin
@rule:migrate-services @fix:auto @map:Layer.sync @T-1331
Scenario: Layer.sync over a thunk with an object body, or a function expression, is typed too
  Given `Layer.sync(Table, () => ({ query: (input) => run(input) }))` and `Layer.sync(Table, function () { return { query: (input) => run(input) }; })`
  When the rule runs with --fix
  Then the entries are `table: (): Table => ({ ... })` and `table: function (): Table { ... }`
```

```gherkin
@rule:migrate-services @fix:auto @map:Layer.mergeAll @T-1331
Scenario: every entry of a merge is typed
  Given `Layer.mergeAll(Layer.succeed(Store, { load: (id) => f(id) }), Layer.succeed(Log, { emit: (line) => write(line) }))`
  When the rule runs with --fix
  Then the map is `{ store: (): Store => ({ ... }), log: (): Log => ({ ... }) }`
```

```gherkin
@rule:migrate-services @fix:auto @map:Layer.succeed @T-1331 @T-1310
Scenario: a static layer of a service class is typed with the class name
  Given a service class `Delivery` with the static layer `static readonly fake = Layer.succeed(this, { send: (r) => ok(r) })`
  When the rule runs with --fix
  Then the exported constant is `deliveryFake = { delivery: (): Delivery => ({ send: (r) => ok(r) }) }`
```

```gherkin
@rule:migrate-services @fix:auto @map:Layer.succeed @T-1331
Scenario: a value that has a type of its own is not annotated (valid shapes keep their old output)
  Given `Layer.succeed(Store, impl)`, `Layer.succeed(Store, makeStore())`, `Layer.sync(Table, makeTable)`, `Layer.sync(Table, () => makeTable())` and `Layer.effect(Store, build())`
  When the rule runs with --fix
  Then the entries read `() => impl`, `() => makeStore()`, `makeTable`, `() => makeTable()` and `() => build()`, with no return type
```

```gherkin
@rule:migrate-services @fix:auto @map:Layer.sync @T-1331
Scenario: a thunk that already has a return type or is async keeps its own (exceptional)
  Given `Layer.sync(Table, (): Table => ({ query: (input) => run(input) }))`
  When the rule runs with --fix
  Then the entry is `table: (): Table => ({ ... })` once, not twice
```

```gherkin
@rule:migrate-services @fix:none @T-1331
Scenario: an already typed factory map is not reported again (valid, idempotent)
  Given `export const live = { store: (): Store => ({ load: (id) => fetchItem(id) }) };`
  When the rule runs
  Then it reports nothing
```

```gherkin
@rule:cli @T-1331 @router:src/aws.ts:23
Scenario: the codemod output type-checks under strict (real codemod, real tsc)
  Given a project with a service interface whose member takes a parameter, a `Layer.sync` thunk and a `Layer.succeed` literal over it, strict with `noImplicitAny`
  When the codemod runs
  Then `tsc --noEmit` reports no TS7006 or TS7031 in the file, and a second codemod run changes nothing
```
