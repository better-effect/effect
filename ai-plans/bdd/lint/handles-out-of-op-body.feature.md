# Feature: handles stay out of op bodies after the codemod (T-1334, router upgrade T-852 run 2)

The scenarios are also in the headers of `packages/lint/test/rules/no-handle-in-op-body.spec.ts` and `packages/lint/test/rules/migrate-run.spec.ts`, and of `packages/cli/test/codemod-handles-out-of-op-body.spec.ts`; unit tests are generated from this description. Parity fixtures: `tools/fixtures/lint-parity/migrate/{src,expected,findings}/run-wire-hoist.*` and `tools/fixtures/lint-parity/recommended/{src,expected,findings}/handle-in-factory-op.*`.

Router evidence (T-852 run 2, read only; router branch `refactor/stripe-router-better-effect-run2`, d4a7b01): `src/secrets.ts:26` and `src/targets.ts:122` hold `signingSecret: () => op<{ deps: ... }>('secrets_L22')(async ({ use, deps }) => { ... const cache = memo(...); return { get: ... } })`; `src/cli/ensure-endpoint.ts:143` holds `run(op('ensure_endpoint_L122')(async ({ use }) => use(provide(main, await use(wire(plainLogger).deps)))), {})`. `no-handle-in-op-body` reported all three.

Idea, two parts.
1. Rule scope. `wire` runs an op that a factory returns once per build, with the deps of that build (`packages/wire/src/wire.ts`, the branch after `await factory(deps, { signal })`). The body of that op is therefore the factory body: a memo made there is made once per wiring, which is what the rule asks for. The memo reads `deps`, so it cannot move to module level, and rewriting the factory into a synchronous `(deps) => { ...; return service }` would change the op shape that migrate-gen writes and lose `use`; the rule gets the scope right instead. A factory op is an `op(...)(body)` that a function returns (arrow expression body, or `return` at the top of a block) and that function is a member of a factory map (an object literal whose members are all functions; spreads allowed) given to `wire(...)`, held by a variable or returned by a function (`satisfies` and `as` looked through). A handle made directly in it, or in a callback of it, is not reported. An op nested inside it (the service member `get: op(...)`) is an op as before. Maps with a non-function member, objects handed to other calls and plain functions that build ops are not factory maps (the handle there is real).
2. Wire hoist. A `run` at module level with a factory map `const` declared above it gets its wiring `const <map>Wiring = wire(<map>, { retryFailedBuild: false });` in front of its statement, and the wrapper op reads `<map>Wiring.deps`; the wrapper no longer builds a handle. A run inside a function, a name that is taken, a map declared later, or a second run of the same map in the file keeps the old in-place form (per-run deps; no duplicate names), which the rule still reports: the user decides.

```gherkin
@rule:no-handle-in-op-body @T-1334 @router:src/secrets.ts:26
Scenario: a memo created in the op that a wire factory returns is valid
  Given `wire({ secret: () => op('secret')(async ({ deps }) => { const cache = memo(load); return { read: (key) => cache(key) } }) })`
  When the rule runs
  Then it reports nothing
```

```gherkin
@rule:no-handle-in-op-body @T-1334 @router:src/targets.ts:122
Scenario: the factory map is a constant, a returned map or a satisfies expression
  Given the same factory op in `const layer = { ... }`, in `() => ({ ... })` with a function expression and a block `return`, and in `{ ... } satisfies Factories`
  When the rule runs
  Then it reports nothing
```

```gherkin
@rule:no-handle-in-op-body @T-1334
Scenario: an op nested in the factory op still reports its handle
  Given `get: op('get')(async () => { const hit = memo(load); ... })` inside the factory op
  When the rule runs
  Then it reports handleInOpBody at the memo call, once
```

```gherkin
@rule:no-handle-in-op-body @T-1334
Scenario: an op that only looks like a factory entry still reports (exceptional)
  Given a map with a non-function member, an object handed to `register(...)`, and a function that no map holds, each returning an op that builds a memo
  When the rule runs
  Then it reports the three memo calls
```

```gherkin
@rule:migrate-run @fix:auto @T-1334 @router:src/cli/ensure-endpoint.ts:143
Scenario: an exported module-level run gets its wiring in front of the export
  Given `const flaky = { store: () => impl }` and `export const r = await run(p, flaky);`
  When the rule runs with --fix
  Then it reports `autoRunFactoryDeps`, writes `const flakyWiring = wire(flaky, { retryFailedBuild: false });` between the two lines and the run reads `flakyWiring.deps`
```

```gherkin
@rule:migrate-run @fix:auto @T-1334
Scenario: a run inside a function, a taken name, two runs of one map and a map declared later keep the wiring in the wrapper (exceptional)
  Given each of the four sources
  When the rule runs with --fix
  Then the wrapper builds `wire(map, { retryFailedBuild: false }).deps` in place and no constant is written
```

```gherkin
@rule:migrate-run @T-1334
Scenario: the hoisted output is clean (idempotent)
  Given the output of the first scenario
  When the rule runs
  Then it reports nothing
```

```gherkin
@rule:cli @T-1334 @router:src/secrets.ts:26
Scenario: the real codemod output of the router shapes passes the handle check
  Given a project with a service whose `Layer.effect` builds `Cache.makeWith` over a service it reads, a plain layer and a module-level `Effect.runPromiseExit(main.pipe(Effect.provide(plainLogger)))`
  When the codemod runs, then `better-effect check` runs
  Then the memo is in the factory op, `const plainLoggerWiring = wire(plainLogger, ...)` stands in front of the run, `check` has no `no-handle-in-op-body` finding, and a second codemod run changes nothing
```

```gherkin
@rule:cli @T-1334
Scenario: a cache built in a plain op that reads a service stays reported (exceptional)
  Given an `Effect.gen` outside any layer that reads a service and builds `Cache.makeWith` over it
  When the codemod runs, then `check` runs
  Then `check` reports exactly one `no-handle-in-op-body` finding
```
