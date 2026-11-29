/*
# Feature: yagni-effect/migrate-services (packages/eslint-plugin-yagni-effect, src/rules/migrate-services.ts)

Task T-337. Rule kind: migration. Mode: syntax. Fix: auto (service class with an empty body), suggest, manual.

Idea (R3 mapping, core.md section 7): a service is no longer a class plus a layer but a plain interface (the shape) held in the `deps` object, built by a factory entry that `wire()` runs, with `lazy()` as the replacement of a managed runtime. Dependency keys are the lowerCamel of the class name, a leading acronym fully lower-cased (`SQSClient` gives `sqsClient`); the string key given to `Context.Service(...)('key')` is dropped (D-YE-03).

Rewrites:
- `class X extends Context.Service<X, Shape>()('key') {}` with an empty body becomes `interface X { ...members }` when `Shape` is an inline object type, and `type X = Shape` when `Shape` is a named type. `export`, comments directly above and type parameters are kept. Member types that mention `Effect.Effect<...>` keep their text; migrate-gen turns them into `Op<...>` (D-YE-05).
- The older spellings `Context.Tag('key')<X, Shape>()` and `Context.GenericTag` are treated the same way.
- A service class with static members (typically `static readonly layer = Layer.effect(this, ...)`) is suggestion-only: interface plus a factory function.
- `Layer.succeed(X, impl)`, `Layer.sync(X, f)` and `Layer.effect(X, effect)` become factory map entries (suggestion). `Layer.mergeAll` / `Layer.provideMerge` become spreads of factory maps (suggestion). `ManagedRuntime.make(layer)` plus `rt.runPromise(eff)` becomes `lazy(() => wire(factories))` plus `runOrThrow(eff, await getDeps())` (suggestion).
- Layer types, `Layer.scoped`, `Context.Reference` defaults and static non-layer members are manual.
- `yield* X` is handled by migrate-gen (it becomes `deps.x`); `Layer.*` usage is handled here.

Message ids: `autoServiceInterface` (auto), `suggestServiceFactory` (suggestion id `toFactory`, guide `#services-wire`), `suggestLayerEntry` (suggestion id `toFactoryEntry`), `suggestLayerMerge` (suggestion id `toFactoryMap`), `suggestManagedRuntime` (suggestion id `toLazyWire`, guide `#runtime-lazy`), `manualLayerType`, `manualServiceMember` (no fix). Guide anchor `#services-wire`. Imports are not edited here (D-YE-06). How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/migrate-services` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Context`, `Layer`, `Effect`, `ManagedRuntime` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Auto

```gherkin
@rule:migrate-services @fix:auto @map:Context.Service @D-YE-03 @pr55:src/cli/endpoint.ts:40
Scenario: a service class without a body becomes an interface
  Given the source below
  When the rule runs with --fix
  Then it reports `autoServiceInterface` at 1:14 and the output is the second block
  And `Effect.Effect` in the member stays for migrate-gen
```
```ts
export class RouterLog extends Context.Service<RouterLog, { readonly emit: (e: LogEntry) => Effect.Effect<void> }>()('router/RouterLog') {}
```
```ts
export interface RouterLog { readonly emit: (e: LogEntry) => Effect.Effect<void> }
```

```gherkin
@rule:migrate-services @fix:auto @map:Context.Service @D-YE-03 @pr55:src/config.ts:31
Scenario: the shape is a named type
  Given the shape is `RouterSettings`
  When the rule runs with --fix
  Then the output is a type alias
```
```ts
class RouterConfig extends Context.Service<RouterConfig, RouterSettings>()('k') {}
```
```ts
type RouterConfig = RouterSettings;
```

```gherkin
@rule:migrate-services @fix:auto @map:Context.Service @D-YE-03
Scenario: the key string that differs from the class name is dropped
  Given a service key `'pkg/Other'` on class `A`
  When the rule runs with --fix
  Then the string is gone, the key used by the rest of the migration is `a` (from the class name)
```
```ts
class A extends Context.Service<A, S>()('pkg/Other') {}
```
```ts
type A = S;
```

```gherkin
@rule:migrate-services @fix:auto @map:Context.Tag @D-YE-03
Scenario: the older Context.Tag spelling
  Given `class Db extends Context.Tag('Db')<Db, { readonly query: (q: string) => Promise<Row[]> }>() {}`
  When the rule runs with --fix
  Then it becomes an interface in the same way
```
```ts
class Db extends Context.Tag('Db')<Db, { readonly query: (q: string) => Promise<Row[]> }>() {}
```
```ts
interface Db { readonly query: (q: string) => Promise<Row[]> }
```

```gherkin
@rule:migrate-services @fix:auto @map:Context.Service @D-YE-03
Scenario: a generic service class keeps its type parameters
  Given `class Repo<T> extends Context.Service<Repo<T>, RepoShape<T>>()('r') {}`
  When the rule runs with --fix
  Then the type parameters move to the alias
```
```ts
class Repo<T> extends Context.Service<Repo<T>, RepoShape<T>>()('r') {}
```
```ts
type Repo<T> = RepoShape<T>;
```

```gherkin
@rule:migrate-services @fix:auto @map:Context.Service @D-YE-03
Scenario: a doc comment above the class stays above the declaration
  Given a line comment directly above the class
  When the rule runs with --fix
  Then the comment is unchanged and stays attached
```
```ts
// Port over Secrets Manager.
class SecretStore extends Context.Service<SecretStore, SecretStoreShape>()('k') {}
```
```ts
// Port over Secrets Manager.
type SecretStore = SecretStoreShape;
```

## Suggest

```gherkin
@rule:migrate-services @fix:suggest @map:Context.Service @D-YE-03 @pr55:src/delivery.ts:98
Scenario: a service class with a static layer member
  Given a class whose static `alb` member builds the live layer from `RouterConfig`
  When the rule runs with suggestions applied
  Then it reports `suggestServiceFactory` with link `#services-wire`, the autofix output equals the input
  And suggestion `toFactory` produces an interface plus an exported factory taking the needed deps
```
```ts
class Delivery extends Context.Service<Delivery, { readonly send: (r: Req) => Effect.Effect<Out> }>()('k') {
  static readonly alb = Layer.effect(this, Effect.gen(function* () {
    const config = yield* RouterConfig;
    return { send: (r: Req) => sendThroughAlb(config, r) };
  }));
}
```
```ts
interface Delivery { readonly send: (r: Req) => Effect.Effect<Out> }
export const makeDelivery = async ({ routerConfig }: { routerConfig: RouterConfig }): Promise<Delivery> => {
  return { send: (r: Req) => sendThroughAlb(routerConfig, r) };
};
```

```gherkin
@rule:migrate-services @fix:suggest @map:Layer.succeed @D-YE-03 @pr55:src/metrics.ts:10
Scenario: Layer.succeed
  Given `Layer.succeed(RouterLog, impl)`
  When the rule runs with suggestions applied
  Then the suggestion is a factory entry keyed by the lowerCamel class name
```
```ts
Layer.succeed(RouterLog, impl);
```
```ts
{ routerLog: () => impl };
```

```gherkin
@rule:migrate-services @fix:suggest @map:Layer.sync @D-YE-03 @pr55:src/aws.ts:19
Scenario: Layer.sync builds the value lazily
  Given `Layer.sync(LifecycleTable, () => makeTable())`
  When the rule runs with suggestions applied
  Then the entry keeps the thunk
```
```ts
Layer.sync(LifecycleTable, () => makeTable());
```
```ts
{ lifecycleTable: () => makeTable() };
```

```gherkin
@rule:migrate-services @fix:suggest @map:Layer.effect @D-YE-03 @pr55:src/config.ts:81
Scenario: Layer.effect with a try effect
  Given `Layer.effect(RouterConfig, fromPromise(() => readConfig(env), toInvalid))` after other rules ran
  When the rule runs with suggestions applied
  Then the entry is an async factory that throws on failure (wire failures are thrown, not typed)
```
```ts
Layer.effect(RouterConfig, fromPromise(() => readConfig(env), toInvalid));
```
```ts
{ routerConfig: async () => runOrThrow(fromPromise(() => readConfig(env), toInvalid)) };
```

```gherkin
@rule:migrate-services @fix:suggest @map:Layer.provideMerge @D-YE-03 @pr55:src/handler.ts:139
Scenario: mergeAll and provideMerge
  Given `Layer.provideMerge(Layer.mergeAll(a, b), c)`
  When the rule runs with suggestions applied
  Then the suggestion is a spread of the factory maps, in the order the layers provide each other
```
```ts
const factories = Layer.provideMerge(Layer.mergeAll(a, b), c);
```
```ts
const factories = { ...a, ...b, ...c };
```

```gherkin
@rule:migrate-services @fix:suggest @map:ManagedRuntime.make @D-YE-03 @pr55:src/handler.ts:157
Scenario: ManagedRuntime
  Given a runtime created once and used by a handler
  When the rule runs with suggestions applied
  Then it reports `suggestManagedRuntime` with link `#runtime-lazy`
  And the suggestion replaces the runtime by `lazy(() => wire(...))` and `runtime.runPromise(eff)` by `runOrThrow(eff, await getDeps())`
```
```ts
const rt = ManagedRuntime.make(layer);
export const handler = (e: Ev) => rt.runPromise(route(e));
```
```ts
const getDeps = lazy(() => wire(factories));
export const handler = async (e: Ev) => runOrThrow(route(e), await getDeps());
```

## Manual

```gherkin
@rule:migrate-services @fix:manual @map:Layer.Layer @D-YE-03
Scenario: Layer types, scoped layers and Reference defaults
  Given a `Layer.Layer<...>` return type, a `Layer.scoped` call and a `Context.Reference`
  When the rule runs
  Then each reports `manualLayerType` (or `manualServiceMember` for the reference) and offers no fix
```
```ts
export function services(): Layer.Layer<RouterServices, ConfigInvalid> { return build(); }
const l = Layer.scoped(Svc, acquire);
class Level extends Context.Reference<Level>('Level', { defaultValue: () => 1 }) {}
```

```gherkin
@rule:migrate-services @fix:manual @map:Context.Service @D-YE-03
Scenario: static members that are not layers
  Given a service class with a static helper function
  When the rule runs
  Then it reports `manualServiceMember` and offers no fix, because there is no mechanical place for it
```
```ts
class Clockwork extends Context.Service<Clockwork, ClockShape>()('k') {
  static readonly zero = 0;
}
```

## Valid, idempotency, host parity

```gherkin
@rule:migrate-services @fix:none @D-YE-03
Scenario: already migrated
  Given `export interface RouterLog { readonly emit: (e: LogEntry) => void }`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
export interface RouterLog { readonly emit: (e: LogEntry) => void }
```

```gherkin
@rule:migrate-services @fix:none @D-YE-03
Scenario: a class that extends an unrelated Service
  Given `Service` is a local helper, not from effect
  When the rule runs
  Then there is no report
```
```ts
class A extends Service<A>()('x') {}
```

```gherkin
@rule:migrate-services @fix:none @D-YE-05
Scenario: Idempotent second pass
  Given the output of every auto scenario above
  When the rule runs with --fix a second time
  Then it reports 0 diagnostics and the text does not change
```

```gherkin
@rule:migrate-services @fix:auto @D-YE-01
Scenario Outline: Same output in oxlint, ESLint and rslint
  Given the source `class RouterConfig extends Context.Service<RouterConfig, RouterSettings>()('k') {}`
  When the rule runs with --fix in <host>
  Then the output is `type RouterConfig = RouterSettings;` byte for byte
  Examples:
    | host   |
    | oxlint |
    | eslint |
    | rslint |
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt, reportWithSuggestions } from '../support/cases.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';

// The scenarios omit imports; the Background says `Context`, `Layer`, `Effect`, `ManagedRuntime` are imported
// from effect. This header is prepended to code and output of the cases that need it (reports then sit on line 2).
const HEADER = "import { Context, Effect, Layer, ManagedRuntime } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-services] already migrated',
    code: withHeader('export interface RouterLog { readonly emit: (e: LogEntry) => void }'),
  },
  {
    name: '[migrate-services] a class that extends an unrelated Service',
    code: withHeader("class A extends Service<A>()('x') {}"),
  },
  {
    name: '[migrate-services] a local object named Context (not imported from effect)',
    code: lines(
      'const Context = { Service: () => () => class {} };',
      "class B extends Context.Service()('x') {}",
    ),
  },
];

/** One auto scenario: a single `autoServiceInterface` report and the rewritten source. */
function auto(title: string, code: string, output: string): InvalidCase {
  return {
    name: `[migrate-services] ${title}`,
    code: withHeader(code),
    errors: [report('autoServiceInterface')],
    output: withHeader(output),
  };
}

/** One suggest scenario: a single report with one suggestion and no autofix. */
function suggest(
  title: string,
  messageId: string,
  suggestionId: string,
  code: string,
  suggestion: string,
): InvalidCase {
  return {
    name: `[migrate-services] ${title}`,
    code: withHeader(code),
    errors: [
      reportWithSuggestions(messageId, [
        { messageId: suggestionId, output: withHeader(suggestion) },
      ]),
    ],
    output: null,
  };
}

const invalid: InvalidCase[] = [
  {
    name: '[migrate-services] a service class without a body becomes an interface',
    code: withHeader(
      "export class RouterLog extends Context.Service<RouterLog, { readonly emit: (e: LogEntry) => Effect.Effect<void> }>()('router/RouterLog') {}",
    ),
    errors: [reportAt('autoServiceInterface', 2, 14)],
    output: withHeader(
      'export interface RouterLog { readonly emit: (e: LogEntry) => Effect.Effect<void> }',
    ),
  },
  auto(
    'the shape is a named type',
    "class RouterConfig extends Context.Service<RouterConfig, RouterSettings>()('k') {}",
    'type RouterConfig = RouterSettings;',
  ),
  auto(
    'the key string that differs from the class name is dropped',
    "class A extends Context.Service<A, S>()('pkg/Other') {}",
    'type A = S;',
  ),
  auto(
    'the older Context.Tag spelling',
    "class Db extends Context.Tag('Db')<Db, { readonly query: (q: string) => Promise<Row[]> }>() {}",
    'interface Db { readonly query: (q: string) => Promise<Row[]> }',
  ),
  auto(
    'a generic service class keeps its type parameters',
    "class Repo<T> extends Context.Service<Repo<T>, RepoShape<T>>()('r') {}",
    'type Repo<T> = RepoShape<T>;',
  ),
  auto(
    'a doc comment above the class stays above the declaration',
    lines(
      '// Port over Secrets Manager.',
      "class SecretStore extends Context.Service<SecretStore, SecretStoreShape>()('k') {}",
    ),
    lines('// Port over Secrets Manager.', 'type SecretStore = SecretStoreShape;'),
  ),
  suggest(
    'a service class with a static layer member',
    'suggestServiceFactory',
    'toFactory',
    lines(
      "class Delivery extends Context.Service<Delivery, { readonly send: (r: Req) => Effect.Effect<Out> }>()('k') {",
      '  static readonly alb = Layer.effect(this, Effect.gen(function* () {',
      '    const config = yield* RouterConfig;',
      '    return { send: (r: Req) => sendThroughAlb(config, r) };',
      '  }));',
      '}',
    ),
    lines(
      'interface Delivery { readonly send: (r: Req) => Effect.Effect<Out> }',
      'export const makeDelivery = async ({ routerConfig }: { routerConfig: RouterConfig }): Promise<Delivery> => {',
      '  return { send: (r: Req) => sendThroughAlb(routerConfig, r) };',
      '};',
    ),
  ),
  suggest(
    'Layer.succeed',
    'suggestLayerEntry',
    'toFactoryEntry',
    'Layer.succeed(RouterLog, impl);',
    '{ routerLog: () => impl };',
  ),
  suggest(
    'Layer.sync builds the value lazily',
    'suggestLayerEntry',
    'toFactoryEntry',
    'Layer.sync(LifecycleTable, () => makeTable());',
    '{ lifecycleTable: () => makeTable() };',
  ),
  suggest(
    'Layer.effect with a try effect',
    'suggestLayerEntry',
    'toFactoryEntry',
    'Layer.effect(RouterConfig, fromPromise(() => readConfig(env), toInvalid));',
    '{ routerConfig: async () => runOrThrow(fromPromise(() => readConfig(env), toInvalid)) };',
  ),
  suggest(
    'mergeAll and provideMerge',
    'suggestLayerMerge',
    'toFactoryMap',
    'const factories = Layer.provideMerge(Layer.mergeAll(a, b), c);',
    'const factories = { ...a, ...b, ...c };',
  ),
  suggest(
    'ManagedRuntime',
    'suggestManagedRuntime',
    'toLazyWire',
    lines(
      'const rt = ManagedRuntime.make(layer);',
      'export const handler = (e: Ev) => rt.runPromise(route(e));',
    ),
    lines(
      'const getDeps = lazy(() => wire(factories));',
      'export const handler = async (e: Ev) => runOrThrow(route(e), await getDeps());',
    ),
  ),
  {
    name: '[migrate-services] Layer types, scoped layers and Reference defaults',
    code: withHeader(
      lines(
        'export function services(): Layer.Layer<RouterServices, ConfigInvalid> { return build(); }',
        'const l = Layer.scoped(Svc, acquire);',
        "class Level extends Context.Reference<Level>('Level', { defaultValue: () => 1 }) {}",
      ),
    ),
    errors: [report('manualLayerType'), report('manualLayerType'), report('manualServiceMember')],
    output: null,
  },
  {
    name: '[migrate-services] static members that are not layers',
    code: withHeader(
      lines(
        "class Clockwork extends Context.Service<Clockwork, ClockShape>()('k') {",
        '  static readonly zero = 0;',
        '}',
      ),
    ),
    errors: [report('manualServiceMember')],
    output: null,
  },
];

runRuleCases(
  'migrate-services',
  migrateServicesRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
