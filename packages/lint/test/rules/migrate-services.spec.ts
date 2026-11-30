/*
# Feature: yagni-effect/migrate-services (packages/lint, src/rules/migrate-services.ts)

Task T-767 (phase 3 re-plan; supersedes T-337, which was auto for plain classes and suggest/manual for the rest). Rule kind: migration. Mode: syntax. Fix: automatic per file (MG-07); shapes without a safe rewrite are reported as fallbacks and left unchanged. Rule name in configs: `@better-effect/migrate-services`.

Idea (DL-32, DV-18, DV-19): a service is no longer a class plus a layer but a plain interface (the shape) held in the `deps` object, built by a factory entry that `wire()` runs. `wire` is lazy by default, builds each entry once, builds independent entries in parallel, and carries typed build failures (C-WIRE, `ai-plans/bdd/wire/build.feature.md`, `typed-failures.feature.md`). So there is no `lazy(() => wire(...))` any more and no `runOrThrow`. Dependency keys are the lowerCamel of the service class name, a leading acronym fully lower-cased (`SQSClient` gives `sqsClient`); the string key given to the Effect constructor is dropped (D-YE-03).

Rewrites:
- `class X extends Context.Service<X, Shape>()('key') {}` with an empty body becomes `interface X { ...members }` when `Shape` is an inline object type, and `type X = Shape` when `Shape` is a named type. `export`, comments directly above and type parameters are kept; `Effect.Effect<...>` in member types stays for migrate-gen. `Context.Tag('key')<X, Shape>()`, `Context.GenericTag<Shape>('key')` and `Context.Reference` are handled the same way; a `Reference` default value becomes an exported factory entry `<key>Default` (`{ level: () => 1 }`).
- A service class whose static members are layers (`static readonly alb = Layer.effect(this, ...)`) becomes the interface plus an exported factory constant `<key><Member>` next to it, holding the entry; `this` as the tag is dropped.
- `Layer.succeed(X, impl)` becomes the factory entry `{ x: () => impl }`; `Layer.sync(X, f)` becomes `{ x: f }`; `Layer.effect(X, eff)` becomes `{ x: () => eff }` where `eff` is the already migrated op (wire runs it with the deps built so far; its typed failure joins the error type of `deps`, so nothing is thrown).
- `Layer.mergeAll(a, b)`, `Layer.merge(a, b)`, `Layer.provide(a, b)` and `Layer.provideMerge(a, b)` become spreads of factory maps in the order of the arguments (wire resolves the graph from the keys that factories read).
- `ManagedRuntime.make(layer)` becomes `wire(layer, { retryFailedBuild: false })` (T-1180, SP-14, DV-34): an Effect layer memoises a failed build, so the migrated handle keeps that behaviour instead of the `wire` default that builds again on the next run (DL-56). Every `wire` this rule writes carries the option. `runtime.runPromise(x)` becomes the run over the handle, `run(op('<file stem>_L<line>')(async ({ use }) => use(provide(x, await use(rt.deps)))), {})`, unwrapped at the edge: `unwrap(await run(...))` where the call was awaited, `run(...).then(unwrap)` where it was not (T-1180: `unwrap` carries failure, defect and abort alike, so no hand-written kind check is left); `runtime.dispose()` becomes `await rt[Symbol.asyncDispose]()`.
- Layer types, `Layer.scoped` and layers used as values elsewhere are reported (`fallbackLayer`). A static member that is not a layer is reported (`fallbackServiceMember`): there is no mechanical place for it.
- Cross-file work (entry-point graph, the `src/index.ts` composition root, the Lambda inbound recipe) is NOT done here: the CLI compose stage (T-828, T-829) owns it. This rule emits code that type-checks per file. `yield* X` is handled by migrate-gen (it becomes `deps.x`).
- Option `providedDepsExports` (T-1187, T-1000 part 2; type `RuleHints` of `@better-effect/lint`): `{ providedDepsExports?: string[] }`, default none; the CLI importer scan (T-1186) fills it with the names of exports of this file whose call result another file passes as deps. A listed export built from `Layer.succeed` (a constant, or a function whose result it is) gets the plain deps value (`{ store: Store }` / `{ store: impl }`), exactly as if the same file had provided it; any other layer stays the factory thunk (`{ store: () => ... }`, T-880). Entries are strings, other keys and shapes are a schema error. The rule never reads other files.
- Option `plainDepsImports` (T-1270): `{ plainDepsImports?: string[] }`, default none; entries `"<local name>:<Service>"` for imported plain deps factories (T-1187) that this file merges into a layer or a managed runtime; each such item becomes the factory entry `<key>: () => E.<key>` (section "Plain deps layers in a merge or runtime").
- Static members of service classes (T-1310): a use of a static layer, `X.alb`, becomes the exported factory constant `<key><Member>` that the class rewrite writes (`Delivery.alb` gives `deliveryAlb`) when the class is declared in the same file (a use inside the class itself is left to the class rewrite) or when the file lists it in option `staticLayerImports`: entries `"<local>.<member>:<Class>"` (a renamed import gives the alias as `<local>`, the exporter's class name as `<Class>`). The import declaration that brings such a class in gets the constant added after its last specifier. Option `serviceImports`: entries are local names of imported service classes; such an import becomes a `type` specifier once no value use of the name is left (type positions and the static uses that this rule rewrites do not count; `typeof X`, `extends X`, an export list and any other mention do). Both options are filled by the CLI importer scan; the rule never reads other files. A constant name that the file already declares at top level, a computed member, a default or namespace import and an unlisted member are left alone.
- Imports are not edited otherwise (D-YE-06). Guide anchor `#services-wire`.

Message ids and texts (what is wrong, then Fix):
- `autoServiceInterface`: "A service class is a plain interface in the deps object. Fix: declare an interface and read it as `deps.<key>`."
- `autoServiceFactory`: "The static layer becomes a factory entry. Fix: export a map entry `{ key: factory }` for `wire`."
- `autoLayerEntry`: "A layer becomes a factory entry. Fix: write `{ key: () => value }` and pass the map to `wire`."
- `autoLayerMerge`: "Merged layers are merged factory maps. Fix: spread the maps into one object."
- `autoManagedRuntime`: "A managed runtime is a `wire` handle, built lazily on first use. Fix: `wire(factories, { retryFailedBuild: false })` and `unwrap(await run(op, deps))`."
- `fallbackLayer`: "This layer use has no per-file rewrite. Fix: build the dependency from a factory function by hand."
- `fallbackServiceMember`: "This static member has no counterpart on an interface. Fix: move it to a plain function or constant by hand."
- `autoServiceDeps`: "The service named as the R of an effect type is a key of the deps object. Fix: write `{ <key>: X }` and import `X` as a type."
- `autoLayerType`: "A `Layer.Layer<X>` return type is the factory map of the entry. Fix: write `{ <key>: () => X }`."
- `autoStaticLayerUse`: "A static layer of a service class is an exported factory constant. Fix: use the constant named after the service and the member, and import it."
- `autoServiceImport`: "An imported service class is only a type now. Fix: import it with a `type` specifier, and add the factory constants that the file uses."

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `@better-effect/migrate-services` is enabled at severity error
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


```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @D-YE-03 @map:Context.GenericTag
Scenario: Context.GenericTag becomes a type alias
  Given `const Db = Context.GenericTag<DbShape>('Db')`
  When the rule runs with --fix
  Then it becomes `type Db = DbShape;` (the dependency key is `db`)
```
```ts
const Db = Context.GenericTag<DbShape>('Db');
```
```ts
type Db = DbShape;
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @D-YE-03 @map:Context.Reference
Scenario: Context.Reference becomes a type alias plus an entry for its default
  Given a reference class with a default value
  When the rule runs with --fix
  Then the shape becomes a type alias and the default becomes an exported factory entry keyed `level`
```
```ts
class Level extends Context.Reference<Level, number>()('Level', { defaultValue: () => 1 }) {}
```
```ts
type Level = number;
export const levelDefault = { level: () => 1 };
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @D-YE-03 @map:Layer.succeed @pr55:src/metrics.ts:10
Scenario: Layer.succeed becomes a factory entry
  Given `Layer.succeed(RouterLog, impl)`
  When the rule runs with --fix
  Then it reports `autoLayerEntry` and the entry is keyed by the lowerCamel class name
```
```ts
const logLayer = Layer.succeed(RouterLog, impl);
```
```ts
const logLayer = { routerLog: () => impl };
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @D-YE-03 @map:Layer.sync @pr55:src/aws.ts:19
Scenario: Layer.sync builds the value lazily
  Given `Layer.sync(LifecycleTable, () => makeTable())`
  When the rule runs with --fix
  Then the entry keeps the thunk
```
```ts
const tableLayer = Layer.sync(LifecycleTable, () => makeTable());
```
```ts
const tableLayer = { lifecycleTable: () => makeTable() };
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @DL-32 @D-YE-03 @map:Layer.effect @pr55:src/config.ts:81
Scenario: Layer.effect with a try effect becomes a factory with a typed build failure
  Given `Layer.effect(RouterConfig, ...)` whose effect was already turned into an airlock call by migrate-promise-interop
  When the rule runs with --fix
  Then the entry factory returns that op, so a build failure stays typed (it joins the error type of `deps`) and is not thrown
```
```ts
const configLayer = Layer.effect(RouterConfig, airlock({ classify: toInvalid })(() => readConfig(env)));
```
```ts
const configLayer = { routerConfig: () => airlock({ classify: toInvalid })(() => readConfig(env)) };
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @D-YE-03 @map:Layer.provideMerge @map:Layer.mergeAll @pr55:src/handler.ts:139
Scenario: mergeAll and provideMerge become spreads of factory maps
  Given `Layer.provideMerge(Layer.mergeAll(a, b), c)` and `Layer.merge(d, e)`
  When the rule runs with --fix
  Then each becomes one object with the maps spread in argument order, and `autoLayerMerge` is reported once per outermost call
```
```ts
const all = Layer.provideMerge(Layer.mergeAll(a, b), c);
const pair = Layer.merge(d, e);
```
```ts
const all = { ...a, ...b, ...c };
const pair = { ...d, ...e };
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @DL-32 @DV-18 @map:ManagedRuntime.make @pr55:src/handler.ts:160
Scenario: ManagedRuntime and runtime.runPromise become wire and a hoisted run
  Given a runtime created once and used by a handler
  When the rule runs with --fix
  Then it reports `autoManagedRuntime`, the runtime becomes `wire(layer, { retryFailedBuild: false })` (lazy, built once on the first run, no `lazy` wrapper)
  And `rt.runPromise(route(e))` becomes the run of an op that provides the built deps, unwrapped (no `runOrThrow`, no hand-written kind check)
  And the arrow function stays an expression body: `run(...).then(unwrap)`
```
```ts
const rt = ManagedRuntime.make(layer);
export const handler = (e: Ev) => rt.runPromise(route(e));
```
```ts
const rt = wire(layer, { retryFailedBuild: false });
export const handler = (e: Ev) => run(op('sample_L3')(async ({ use }) => use(provide(route(e), await use(rt.deps)))), {}).then(unwrap);
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @DL-32 @map:ManagedRuntime.make
Scenario: runtime.dispose becomes async disposal of the handle
  Given `await rt.dispose()` on a runtime created in the same file
  When the rule runs with --fix
  Then it becomes `await rt[Symbol.asyncDispose]()`
```
```ts
const rt = ManagedRuntime.make(layer);
export async function shutdown() {
  await rt.dispose();
}
```
```ts
const rt = wire(layer, { retryFailedBuild: false });
export async function shutdown() {
  await rt[Symbol.asyncDispose]();
}
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @D-YE-03 @map:Context.Service @pr55:src/delivery.ts:98
Scenario: a service class with a static layer member
  Given a class whose static `alb` member builds the live layer from `RouterConfig`
  When the rule runs with --fix
  Then it reports `autoServiceFactory` and the output is an interface plus an exported factory constant named `<key><Member>`
  And the generator inside keeps its text for migrate-gen, `this` as the tag is dropped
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
export const deliveryAlb = {
  delivery: () => Effect.gen(function* () {
    const config = yield* RouterConfig;
    return { send: (r: Req) => sendThroughAlb(config, r) };
  }),
};
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @D-YE-03 @map:Layer.succeed @t871:e2e-sample/src/store.ts:17
Scenario: the curried Layer.succeed(Tag)(impl) becomes a factory entry
  Given the current spelling `Layer.succeed(Store)(impl)`, where the tag and the value are two calls
  When the rule runs with --fix
  Then it reports `autoLayerEntry` at 1:20 and the entry is keyed by the lowerCamel class name, like the two-argument form
```
```ts
const storeLayer = Layer.succeed(Store)(impl);
```
```ts
const storeLayer = { store: () => impl };
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @D-YE-03 @map:Layer.succeed @t871:e2e-sample/src/store.ts:17
Scenario: the curried Layer.succeed with an object literal wraps the value in parentheses
  Given `Layer.succeed(Store)({ load: ... })`
  When the rule runs with --fix
  Then the factory returns the object, so the value sits in parentheses (a bare brace after the arrow would be a block)
```
```ts
const storeLayer = Layer.succeed(Store)({ load: (id) => fetchItem(id) });
```
```ts
const storeLayer = { store: (): Store => ({ load: (id) => fetchItem(id) }) };
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @DL-32 @map:ManagedRuntime.make @map:Layer.mergeAll @t871:e2e-sample/src/app.ts:9
Scenario: ManagedRuntime over mergeAll of one call becomes wire over a spread
  Given `ManagedRuntime.make(Layer.mergeAll(makeStoreLayer(fetchItem)))`
  When the rule runs with --fix
  Then it reports `autoManagedRuntime` once at 1:34 (no `fallbackLayer`, no separate `autoLayerMerge`)
  And the whole call becomes `wire({ ...makeStoreLayer(fetchItem) }, { retryFailedBuild: false })`, so no `ManagedRuntime` use is left
```
```ts
export const makeRuntime = () => ManagedRuntime.make(Layer.mergeAll(makeStoreLayer(fetchItem)));
```
```ts
export const makeRuntime = () => wire({ ...makeStoreLayer(fetchItem) }, { retryFailedBuild: false });
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @DL-32 @map:ManagedRuntime.make @t871:e2e-sample/src/app.ts:9
Scenario: ManagedRuntime over an already merged map becomes wire
  Given `ManagedRuntime.make({ ...makeStoreLayer(fetchItem) })` (the merge was rewritten in an earlier pass)
  When the rule runs with --fix
  Then it reports `autoManagedRuntime` at 1:34 and the call becomes `wire({ ...makeStoreLayer(fetchItem) }, { retryFailedBuild: false })`
```
```ts
export const makeRuntime = () => ManagedRuntime.make({ ...makeStoreLayer(fetchItem) });
```
```ts
export const makeRuntime = () => wire({ ...makeStoreLayer(fetchItem) }, { retryFailedBuild: false });
```


```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @D-YE-03 @T-879 @map:Context.Service
Scenario: a service declared in the file and named as the R of an effect type becomes a keyed deps object
  Given a service class and a function annotated `Effect.Effect<Item, NotFound, Store>`
  When the rule runs with --fix
  Then it reports `autoServiceInterface` at 2:7 and `autoServiceDeps` at 3:65
  And the class becomes a type alias and the R argument becomes `{ store: Store }` (the key is the one chosen for the class), so the annotated type and the body deps agree
```
```ts
class Store extends Context.Service<Store, StoreShape>()('k') {}
export const load = (id: string): Effect.Effect<Item, NotFound, Store> => impl(id);
```
```ts
type Store = StoreShape;
export const load = (id: string): Effect.Effect<Item, NotFound, { store: Store }> => impl(id);
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @D-YE-03 @T-879 @e2e:e2e-sample/src/lookup.ts:3
Scenario: an imported service named as the R of an op type becomes a keyed deps object and a type-only import
  Given `import { Store } from './store.ts'` where `Store` is now an interface, and a function annotated `Op<Item, NotFound, Store>`
  When the rule runs with --fix
  Then it reports `autoServiceDeps` at 3:54, the R argument becomes `{ store: Store }`
  And the import becomes `import type { Store }` because every remaining use is a type position (a value import of an interface fails under verbatimModuleSyntax, TS1484)
```
```ts
import { Store } from './store.ts';
export const load = (id: string): Op<Item, NotFound, Store> => impl(id);
```
```ts
import type { Store } from './store.ts';
export const load = (id: string): Op<Item, NotFound, { store: Store }> => impl(id);
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @D-YE-03 @T-880 @map:Layer.Layer @e2e:e2e-sample/src/store.ts:17
Scenario: a single-service Layer return type becomes the factory map type
  Given a function annotated `Layer.Layer<Store>` that returns `Layer.succeed(Store)({ load: ... })`
  When the rule runs with --fix
  Then it reports `autoLayerType` at 2:43 and `autoLayerEntry` at 3:10
  And the type becomes `{ store: () => Store }` and the body becomes the factory map, so `id` in the member is typed by context (no implicit any) and the type and the value agree
  And a layer type with an error argument or more than one service keeps `fallbackLayer`
```
```ts
export function makeStoreLayer(f: Fetch): Layer.Layer<Store> {
  return Layer.succeed(Store)({ load: (id) => f(id) });
}
```
```ts
export function makeStoreLayer(f: Fetch): { store: () => Store } {
  return { store: (): Store => ({ load: (id) => f(id) }) };
}
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @DL-32 @T-881 @map:ManagedRuntime.make @e2e:e2e-sample/test/sample.test.ts:22
Scenario: runPromise and dispose in statement position are rewritten, not only arrow bodies
  Given a runtime made by `ManagedRuntime.make`, `const out = await rt.runPromise(handler(ids))` and `await rt.dispose()` in a function body
  When the rule runs with --fix
  Then it reports `autoManagedRuntime` once at 1:12 and no `rt.runPromise` / `rt.dispose` is left
  And the awaited run is `const out = unwrap(await run(...))`; the disposal is `await rt[Symbol.asyncDispose]()`
```
```ts
const rt = ManagedRuntime.make(layer);
export async function check(ids: string[]) {
  const out = await rt.runPromise(handler(ids));
  await rt.dispose();
  return out;
}
```
```ts
const rt = wire(layer, { retryFailedBuild: false });
export async function check(ids: string[]) {
  const out = unwrap(await run(op('sample_L4')(async ({ use }) => use(provide(handler(ids), await use(rt.deps)))), {}));
  await rt[Symbol.asyncDispose]();
  return out;
}
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @DL-32 @T-881 @map:ManagedRuntime.make @e2e:e2e-sample/test/sample.test.ts:21
Scenario: a runtime handed out by a factory function of the file is still a managed runtime for its consumers
  Given `const makeRuntime = () => ManagedRuntime.make(layer)` and a consumer that does `const rt = makeRuntime()` and uses `rt.runPromise(...)` and `rt.dispose()`
  When the rule runs with --fix
  Then it reports `autoManagedRuntime` once at 1:27 (the factory body) and the consumer's `rt` uses are rewritten exactly as for a runtime made in place
```
```ts
const makeRuntime = () => ManagedRuntime.make(layer);
export async function check(ids: string[]) {
  const rt = makeRuntime();
  const out = await rt.runPromise(handler(ids));
  await rt.dispose();
  return out;
}
```
```ts
const makeRuntime = () => wire(layer, { retryFailedBuild: false });
export async function check(ids: string[]) {
  const rt = makeRuntime();
  const out = unwrap(await run(op('sample_L5')(async ({ use }) => use(provide(handler(ids), await use(rt.deps)))), {}));
  await rt[Symbol.asyncDispose]();
  return out;
}
```

## Fallback reports (no edit)

```gherkin
@rule:migrate-services @fix:none @phase3 @MG-07 @D-YE-03 @map:Layer.Layer
Scenario: Layer types and scoped layers
  Given a `Layer.Layer<...>` return type and a `Layer.scoped` call
  When the rule runs
  Then each reports `fallbackLayer` and the text does not change
```
```ts
export function services(): Layer.Layer<RouterServices, ConfigInvalid> { return build(); }
const l = Layer.scoped(Svc, acquire);
```

```gherkin
@rule:migrate-services @fix:none @phase3 @MG-07 @D-YE-03 @map:Context.Service
Scenario: a static member that is not a layer
  Given a service class with a static helper constant
  When the rule runs
  Then it reports `fallbackServiceMember` and the text does not change (there is no mechanical place for it)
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
  Given `export interface RouterLog { readonly emit: (e: LogEntry) => void }` and a `wire(...)` handle
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
export interface RouterLog { readonly emit: (e: LogEntry) => void }
const rt = wire({ routerLog: () => impl });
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
@rule:migrate-services @fix:none @D-YE-03
Scenario: a runPromise method of an object that is not a managed runtime from effect
  Given `client.runPromise(x)` where `client` is not created by `ManagedRuntime.make`
  When the rule runs
  Then there is no report
```
```ts
client.runPromise(x);
```

```gherkin
@rule:migrate-services @fix:none @T-879
Scenario: an R argument that is already a keyed deps object or never
  Given `Op<Item, NotFound, { store: Store }>` with a type-only import, and `Op<Item, NotFound, never>`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
import type { Store } from './store.ts';
export const a = (id: string): Op<Item, NotFound, { store: Store }> => impl(id);
export const b = (id: string): Op<Item, NotFound, never> => impl(id);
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

## Gap scenarios from the e2e re-run #3 (T-886, T-887)

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @D-YE-03 @T-886 @map:Layer.succeed @map:Layer.Layer @e2e:e2e-sample/src/store.ts:17
Scenario: a layer function whose result is provided as deps in the same file returns the plain service value
  Given a function annotated `Layer.Layer<Store>` that returns `Layer.succeed(Store)({ load: ... })`, and the file hands `makeStoreLayer(f)` to `Effect.provide` as the deps
  When the rule runs with --fix
  Then it reports `autoLayerType` at 2:43 and `autoLayerEntry` at 3:10
  And the type becomes `{ store: Store }` and the body `{ store: { load: ... } }` (no thunk: a deps object holds the service itself, the factory shape is only for `wire`), so the result is usable as the deps of `run` and `provide`
  And the `Effect.provide` call is left for migrate-run
```
```ts
export function makeStoreLayer(f: Fetch): Layer.Layer<Store> {
  return Layer.succeed(Store)({ load: (id) => f(id) });
}
export const check = Effect.provide(program, makeStoreLayer(f));
```
```ts
export function makeStoreLayer(f: Fetch): { store: Store } {
  return { store: { load: (id) => f(id) } };
}
export const check = Effect.provide(program, makeStoreLayer(f));
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @D-YE-03 @T-886 @map:Layer.succeed @e2e:e2e-sample/test/sample.test.ts:33
Scenario: a layer constant provided as deps in the same file holds the plain service value
  Given `const okStore = Layer.succeed(Store)({ load: ... })` and `Effect.provide(program, okStore)` in the same file
  When the rule runs with --fix
  Then it reports `autoLayerEntry` at 2:17 and the constant becomes `{ store: { load: ... } }`
  And a layer constant that is only handed to `ManagedRuntime.make` or merged into another layer stays a factory entry `{ store: () => ... }`
```
```ts
const okStore = Layer.succeed(Store)({ load: (id) => f(id) });
export const check = Effect.provide(program, okStore);
```
```ts
const okStore = { store: { load: (id) => f(id) } };
export const check = Effect.provide(program, okStore);
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @D-YE-03 @T-887 @map:ManagedRuntime.make @e2e:e2e-sample/test/sample.test.ts:21
Scenario: a runtime handle from an imported factory function is consumed through the wire handle
  Given `const rt = makeRuntime(items)` where `makeRuntime` is imported from a relative module (the file that builds it was migrated to `wire`), and the same `rt` calls `rt.runPromise(...)` and `rt.dispose()`
  When the rule runs with --fix
  Then it reports `autoManagedRuntime` at the `rt.runPromise` call (5:21)
  And `runPromise` becomes `unwrap(await run(...))` over `rt.deps` and `dispose()` becomes `await rt[Symbol.asyncDispose]()` (the `Wired` handle has no `runPromise` or `dispose` member)
  And a receiver of the same shape that never calls `dispose()` is not a runtime handle: no report
```
```ts
import { makeRuntime } from './app.ts';
export async function check(ids: string[]) {
  const rt = makeRuntime(items);
  const out = await rt.runPromise(handler(ids));
  await rt.dispose();
  return out;
}
```
```ts
import { makeRuntime } from './app.ts';
export async function check(ids: string[]) {
  const rt = makeRuntime(items);
  const out = unwrap(await run(op('sample_L5')(async ({ use }) => use(provide(handler(ids), await use(rt.deps)))), {}));
  await rt[Symbol.asyncDispose]();
  return out;
}
```
```ts
import { makeClient } from './client.ts';
export async function check(x: Job) {
  const c = makeClient();
  return c.runPromise(x);
}
```

## Cross-file deps hint (T-1187)

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @D-YE-03 @T-1187 @map:Layer.Layer @e2e:e2e-sample/src/store.ts:17
Scenario: a listed layer function returns the plain service value although the file never provides it
  Given the option `{ providedDepsExports: ['makeStoreLayer'] }` and a function annotated `Layer.Layer<Store>` that returns `Layer.succeed(Store)({ load: ... })`, with no `Effect.provide` in the file
  When the rule runs with --fix
  Then it reports `autoLayerType` at 2:43 and `autoLayerEntry` at 3:10
  And the type becomes `{ store: Store }` and the body `{ store: { load: ... } }` (no thunk), the same output as when the file itself provides it
```
```ts
export function makeStoreLayer(f: Fetch): Layer.Layer<Store> {
  return Layer.succeed(Store)({ load: (id) => f(id) });
}
```
```ts
export function makeStoreLayer(f: Fetch): { store: Store } {
  return { store: { load: (id) => f(id) } };
}
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @D-YE-03 @T-1187 @map:Layer.succeed @e2e:e2e-sample/test/sample.test.ts:33
Scenario: a listed layer constant holds the plain service value
  Given the option `{ providedDepsExports: ['storeLayer'] }` and `export const storeLayer = Layer.succeed(Store)({ load: ... })`
  When the rule runs with --fix
  Then it reports `autoLayerEntry` at 2:27 and the constant becomes `{ store: { load: ... } }`
```
```ts
export const storeLayer = Layer.succeed(Store)({ load: (id) => f(id) });
```
```ts
export const storeLayer = { store: { load: (id) => f(id) } };
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @D-YE-03 @T-1187 @T-880 @map:Layer.Layer
Scenario: without a hint, or with an empty or unrelated list, the layer function stays a factory thunk
  Given a function annotated `Layer.Layer<Store>` that returns `Layer.succeed(Store)({ load: ... })`, with no provide in the file
  When the rule runs with the option `{ providedDepsExports: [] }`, or `{ providedDepsExports: ['otherLayer'] }`, or with no option
  Then it reports `autoLayerType` at 2:43 and `autoLayerEntry` at 3:10
  And the type becomes `{ store: () => Store }` and the body `{ store: (): Store => ({ load: ... }) }` (behaviour of T-880 is unchanged)
```
```ts
export function makeStoreLayer(f: Fetch): Layer.Layer<Store> {
  return Layer.succeed(Store)({ load: (id) => f(id) });
}
```
```ts
export function makeStoreLayer(f: Fetch): { store: () => Store } {
  return { store: (): Store => ({ load: (id) => f(id) }) };
}
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @D-YE-03 @T-1187 @map:Layer.effect
Scenario: a listed layer that is not built from a plain value keeps the factory thunk
  Given the option `{ providedDepsExports: ['storeLayer'] }` and `export const storeLayer = Layer.effect(Store)(make)` (the service is built by an op, so there is no plain value to hand over)
  When the rule runs with --fix
  Then it reports `autoLayerEntry` at 2:27 and the constant becomes `{ store: () => make }`
```
```ts
export const storeLayer = Layer.effect(Store)(make);
```
```ts
export const storeLayer = { store: () => make };
```

```gherkin
@rule:migrate-services @fix:none @phase3 @DL-56 @T-1187
Scenario: the option shape is checked by the rule schema
  Given the rule options `{ providedDepsExports: ['makeStoreLayer'] }`, `{ providedDepsExports: [] }` and `{}`
  When the rule is configured
  Then the host accepts each of them, and also a configuration without options
  And `{ providedDepsExports: 'makeStoreLayer' }`, `{ providedDepsExports: [1] }` and the unknown key `{ provided: [] }` are rejected with a configuration error for the rule schema
```

## Plain deps layers in a merge or runtime (T-1270, e2e re-run #7)

T-1187 turns an exported layer function into a plain deps factory when another file provides it; a THIRD file that merges the same function into `ManagedRuntime.make(Layer.mergeAll(...))` would otherwise spread the plain value into `wire`, which needs factories (`wire: factories must be functions`). The CLI importer scan gives that reading file the option `plainDepsImports`: entries `"<local name>:<Service>"`, the local bound name (a renamed import gives the alias) and the service identifier of the exporter's `Layer.succeed(Service)`. A listed item `E` (a call of the name, or the bare name) that is an argument of a merge or the layer of `ManagedRuntime.make` becomes the factory entry `<key>: () => E.<key>`, `key` being the dependency key of `Service`. An entry without `:` is ignored. The rule never reads other files.

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @DL-32 @T-1270 @map:ManagedRuntime.make @map:Layer.mergeAll @e2e:e2e-sample/src/app.ts:9
Scenario: a listed plain deps call merged into a runtime becomes a factory entry
  Given the rule option `{ plainDepsImports: ['makeStoreLayer:Store'] }` and `ManagedRuntime.make(Layer.mergeAll(makeStoreLayer(fetchItem)))`
  When the rule runs with --fix
  Then it reports `autoManagedRuntime` once at 2:34 and the call becomes `wire({ store: () => makeStoreLayer(fetchItem).store }, { retryFailedBuild: false })`
```
```ts
export const makeRuntime = () => ManagedRuntime.make(Layer.mergeAll(makeStoreLayer(fetchItem)));
```
```ts
export const makeRuntime = () => wire({ store: () => makeStoreLayer(fetchItem).store }, { retryFailedBuild: false });
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @DL-32 @T-1270 @map:ManagedRuntime.make
Scenario: a listed plain deps call that is the runtime layer itself becomes a factory map
  Given the rule option `{ plainDepsImports: ['makeStoreLayer:Store'] }` and `ManagedRuntime.make(makeStoreLayer(fetchItem))`
  When the rule runs with --fix
  Then it reports `autoManagedRuntime` at 2:34 and the call becomes `wire({ store: () => makeStoreLayer(fetchItem).store }, { retryFailedBuild: false })`
```
```ts
export const makeRuntime = () => ManagedRuntime.make(makeStoreLayer(fetchItem));
```
```ts
export const makeRuntime = () => wire({ store: () => makeStoreLayer(fetchItem).store }, { retryFailedBuild: false });
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @DL-32 @T-1270 @map:Layer.mergeAll
Scenario: a listed constant in a plain merge becomes an entry next to the spread of a normal layer
  Given the rule option `{ plainDepsImports: ['storeDeps:SQSClient'] }` and `Layer.mergeAll(storeDeps, logLayer)`
  When the rule runs with --fix
  Then it reports `autoLayerMerge` at 2:20 and the merge becomes `{ sqsClient: () => storeDeps.sqsClient, ...logLayer }`
```
```ts
export const all = Layer.mergeAll(storeDeps, logLayer);
```
```ts
export const all = { sqsClient: () => storeDeps.sqsClient, ...logLayer };
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @DL-32 @T-1270 @map:ManagedRuntime.make
Scenario: an unlisted name, an empty list and an entry without a service keep the spread
  Given the rule options `{ plainDepsImports: ['otherLayer:Other'] }`, `{ plainDepsImports: [] }` and `{ plainDepsImports: ['makeStoreLayer'] }`
  When the rule runs with --fix over `ManagedRuntime.make(Layer.mergeAll(makeStoreLayer(fetchItem)))`
  Then each output is `wire({ ...makeStoreLayer(fetchItem) }, { retryFailedBuild: false })`, as without the option
```

```gherkin
@rule:migrate-services @fix:none @phase3 @DL-56 @T-1270
Scenario: the plain deps option shape is checked by the rule schema
  Given the rule options `{ plainDepsImports: ['makeStoreLayer:Store'] }`, `{ plainDepsImports: [] }` and both options together
  When the rule is configured
  Then the host accepts each of them
  And `{ plainDepsImports: 'makeStoreLayer:Store' }` and `{ plainDepsImports: [1] }` are rejected with a configuration error for the rule schema
```

## Named ops (SP-15, DL-50, DV-37, T-1053c)

The only op this rule writes is the run wrapper of a managed runtime (`runtime.runPromise(x)`, message `autoManagedRuntime`): `op()(async ({ use }) => use(provide(x, await use(rt.deps))))`. It is named where it is defined, in its final SP-15 form, `op<Spec>('name')(async (ctx) => …)`: the name is the string argument of `op` and the body stays an arrow. The wrapper is an argument of `run`, so it has no binding of its own and is always named by the fallback site name `<file stem>_L<line>`, the line being that of the `runPromise` call in the source; a const that receives the run result (`const out = await rt.runPromise(...)`) holds a value, not the op, so it never lends its name. A name that the body already mentions as an identifier gets the suffix `Op`. A body that uses `this` or `arguments` stays an arrow and is named like any other op. Naming is shared with migrate-combinators and migrate-run (`kit/op-naming.ts`). The scenarios of this feature that write the wrapper run on the file `src/sample.ts` (the ManagedRuntime scenarios above show `sample_L3`, `sample_L4` and `sample_L5`).

```gherkin
@rule:migrate-services @fix:auto @SP-15 @DL-50 @DV-37 @T-1053c @map:ManagedRuntime.make
Scenario: a runPromise that cannot be hoisted is named in its then form too
  Given `src/sample.ts` with `const rt = ManagedRuntime.make(layer)` and `return rt.runPromise(handler(ids))` on line 4 inside a function that is not async
  When the rule runs with --fix
  Then the op is named `'sample_L4'` and the run keeps its `.then` form: `.then(unwrap)`
```
```ts
const rt = ManagedRuntime.make(layer);
export function start(ids: string[]) {
  return rt.runPromise(handler(ids));
}
```
```ts
const rt = wire(layer, { retryFailedBuild: false });
export function start(ids: string[]) {
  return run(op('sample_L4')(async ({ use }) => use(provide(handler(ids), await use(rt.deps)))), {}).then(unwrap);
}
```

```gherkin
@rule:migrate-services @fix:auto @SP-15 @DL-50 @DV-37 @T-1053c @map:ManagedRuntime.make
Scenario: a site name the operand already mentions gets the Op suffix
  Given `rt.runPromise(sample_L3)` on line 3 of `src/sample.ts`, whose operand is an identifier equal to the site name
  When the rule runs with --fix
  Then the wrapper is named `sample_L3Op`, so the operand is not shadowed
```
```ts
const rt = ManagedRuntime.make(layer);
export const handler = (e: Ev) => rt.runPromise(sample_L3);
```
```ts
const rt = wire(layer, { retryFailedBuild: false });
export const handler = (e: Ev) => run(op('sample_L3Op')(async ({ use }) => use(provide(sample_L3, await use(rt.deps)))), {}).then(unwrap);
```

```gherkin
@rule:migrate-services @fix:auto @SP-15 @DL-50 @DV-37 @T-1053c @map:ManagedRuntime.make
Scenario: an operand that uses this keeps the arrow and is named (exceptional)
  Given `rt.runPromise(this.route(e))`, whose body would change meaning as a function expression
  When the rule runs with --fix
  Then the wrapper keeps `async ({ use }) =>`
```
```ts
const rt = ManagedRuntime.make(layer);
export const handler = (e: Ev) => rt.runPromise(this.route(e));
```
```ts
const rt = wire(layer, { retryFailedBuild: false });
export const handler = (e: Ev) => run(op('sample_L3')(async ({ use }) => use(provide(this.route(e), await use(rt.deps)))), {}).then(unwrap);
```

```gherkin
@rule:migrate-services @fix:auto @SP-14 @DV-34 @DL-56 @T-1180 @map:ManagedRuntime.make
Scenario: an awaited runPromise statement is unwrapped in place and no hand-written kind check is left
  Given `await rt.runPromise(handler(ids));` as a statement of an async function, on line 4 of `src/sample.ts`
  When the rule runs with --fix
  Then the runtime is `wire(layer, { retryFailedBuild: false })` and the statement is `unwrap(await run(...));`
  And the output holds no `kind` comparison
```
```ts
const rt = ManagedRuntime.make(layer);
export async function warm(ids: string[]) {
  await rt.runPromise(handler(ids));
}
```
```ts
const rt = wire(layer, { retryFailedBuild: false });
export async function warm(ids: string[]) {
  unwrap(await run(op('sample_L4')(async ({ use }) => use(provide(handler(ids), await use(rt.deps)))), {}));
}
```

```gherkin
@rule:migrate-services @fix:auto @SP-14 @DV-34 @DL-56 @T-1180 @map:ManagedRuntime.make
Scenario: a runPromise that is returned without await in an async function keeps the promise and unwraps with then (exceptional)
  Given `return rt.runPromise(handler(ids));` inside an async function, on line 4 of `src/sample.ts`
  When the rule runs with --fix
  Then the returned value is still a promise: `run(...).then(unwrap)`
  And the runtime carries `{ retryFailedBuild: false }`
```
```ts
const rt = ManagedRuntime.make(layer);
export async function start(ids: string[]) {
  return rt.runPromise(handler(ids));
}
```
```ts
const rt = wire(layer, { retryFailedBuild: false });
export async function start(ids: string[]) {
  return run(op('sample_L4')(async ({ use }) => use(provide(handler(ids), await use(rt.deps)))), {}).then(unwrap);
}
```

## Static members of service classes and imports of service classes (T-1310, router upgrade T-852)

A service class with static layers is split into an interface and the constants `<key><Member>`, but every other mention of the old name kept pointing at the removed class value (`Discovery.layer`, `Delivery.alb`, value imports that are type-only now: TS2693, TS1484). The class file rewrites the uses in its own file; every other file gets the hints `staticLayerImports` and `serviceImports` from the CLI importer scan (`ai-plans/bdd/cli/codemod-service-statics.feature.md`). Minimal shapes below come from the router's `delivery.ts`, `targets.ts`, `handler.ts` and `index.ts`.

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @T-1310 @map:Context.Service @map:Layer.sync
Scenario: a use of a static layer in the class file becomes the factory constant
  Given a service class with the static layer `alb` and `export const live = Delivery.alb;` after it
  When the rule runs with --fix
  Then it reports `autoServiceFactory` on the class and `autoStaticLayerUse` at 5:21
  And the use reads `deliveryAlb`
```
```ts
class Delivery extends Context.Service<Delivery, { readonly send: (r: Req) => Out }>()('k') {
  static readonly alb = Layer.sync(this, makeAlb);
}
export const live = Delivery.alb;
```
```ts
interface Delivery { readonly send: (r: Req) => Out }
export const deliveryAlb = {
  delivery: makeAlb,
};
export const live = deliveryAlb;
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @T-1310 @map:Context.Service @map:Layer.succeed
Scenario: every static layer of the class gets its own constant name and every use is rewritten
  Given a service class with the static layers `layer` and `fake`, each used more than once
  When the rule runs with --fix
  Then the uses read `discoveryLayer` and `discoveryFake`
```
```ts
class Discovery extends Context.Service<Discovery, DiscoveryShape>()('k') {
  static readonly layer = Layer.sync(this, makeDiscovery);
  static readonly fake = Layer.succeed(this, stub);
}
export const prod = [Discovery.layer];
export const test = [Discovery.fake, Discovery.layer];
```
```ts
type Discovery = DiscoveryShape;
export const discoveryLayer = {
  discovery: makeDiscovery,
};
export const discoveryFake = {
  discovery: () => stub,
};
export const prod = [discoveryLayer];
export const test = [discoveryFake, discoveryLayer];
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @T-1310 @map:Context.Service
Scenario: an imported static layer becomes the constant, the import gets it and the class import becomes a type
  Given the options `{ staticLayerImports: ['Delivery.alb:Delivery'], serviceImports: ['Delivery'] }`
  And `import { Delivery, makeRequest } from './delivery.ts'` and `export const live = Delivery.alb;`
  When the rule runs with --fix
  Then it reports `autoServiceImport` at 2:1 and `autoStaticLayerUse` at 3:21
  And the import is `import { type Delivery, makeRequest, deliveryAlb }` and the use reads `deliveryAlb`
  And the next pass drops `type Delivery`, which nothing names any more (T-1390, `ai-plans/bdd/lint/import-hygiene.feature.md`)
```
```ts
import { Delivery, makeRequest } from './delivery.ts';
export const live = Delivery.alb;
```
```ts
import { type Delivery, makeRequest, deliveryAlb } from './delivery.ts';
export const live = deliveryAlb;
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @T-1310 @map:Context.Service
Scenario: a renamed import is read through its alias and keeps the alias in the type specifier
  Given the options `{ staticLayerImports: ['Post.alb:Delivery'], serviceImports: ['Post'] }`
  And `import { Delivery as Post } from './delivery.ts'` and `export const live = Post.alb;`
  When the rule runs with --fix
  Then the import is `import { type Delivery as Post, deliveryAlb }` and the use reads `deliveryAlb`
```
```ts
import { Delivery as Post } from './delivery.ts';
export const live = Post.alb;
```
```ts
import { type Delivery as Post, deliveryAlb } from './delivery.ts';
export const live = deliveryAlb;
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @T-1310 @map:Context.Service
Scenario: two classes of one import are both handled in one edit of the declaration
  Given the options list `Delivery.alb:Delivery`, `Discovery.layer:Discovery` and both names as services
  When the rule runs with --fix over `import { Delivery, Discovery } from './services.ts'` and the two uses
  Then the import is `import { type Delivery, type Discovery, deliveryAlb, discoveryLayer }`
```
```ts
import { Delivery, Discovery } from './services.ts';
export const live = [Delivery.alb, Discovery.layer];
```
```ts
import { type Delivery, type Discovery, deliveryAlb, discoveryLayer } from './services.ts';
export const live = [deliveryAlb, discoveryLayer];
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @T-1310 @map:Context.Service
Scenario: the constant is already imported, so only the use and the type specifier change
  Given the options `{ staticLayerImports: ['Delivery.alb:Delivery'], serviceImports: ['Delivery'] }`
  And `import { Delivery, deliveryAlb } from './delivery.ts'` and `export const live = Delivery.alb;`
  When the rule runs with --fix
  Then the import is `import { type Delivery, deliveryAlb }` and the use reads `deliveryAlb`
```
```ts
import { Delivery, deliveryAlb } from './delivery.ts';
export const live = Delivery.alb;
```
```ts
import { type Delivery, deliveryAlb } from './delivery.ts';
export const live = deliveryAlb;
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @T-1310 @map:Context.Service
Scenario: a class that is still read as a value keeps its value import and only gains the constant
  Given the options `{ staticLayerImports: ['Delivery.alb:Delivery'], serviceImports: ['Delivery'] }`
  And a file that uses `Delivery.alb` and also reads `Delivery.tag`
  When the rule runs with --fix
  Then the import is `import { Delivery, deliveryAlb }`
```
```ts
import { Delivery } from './delivery.ts';
export const live = Delivery.alb;
export const tag = Delivery.tag;
```
```ts
import { Delivery, deliveryAlb } from './delivery.ts';
export const live = deliveryAlb;
export const tag = Delivery.tag;
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @T-1310 @map:Context.Service
Scenario: an earlier pass already wrote the type specifier, the use is still rewritten and the constant added
  Given the options `{ staticLayerImports: ['Delivery.alb:Delivery'], serviceImports: ['Delivery'] }`
  And `import { type Delivery } from './delivery.ts'` and `export const live = Delivery.alb;` (the layer merge of the same file was rewritten first)
  When the rule runs with --fix
  Then the import is `import { type Delivery, deliveryAlb }` and the use reads `deliveryAlb`
```
```ts
import { type Delivery } from './delivery.ts';
export const live = Delivery.alb;
```
```ts
import { type Delivery, deliveryAlb } from './delivery.ts';
export const live = deliveryAlb;
```

```gherkin
@rule:migrate-services @fix:auto @phase3 @MG-07 @T-1310 @map:Context.Service
Scenario: an imported service class that is only named in types becomes a type import
  Given the option `{ serviceImports: ['RouterConfig'] }` and `import { RouterConfig, text } from './config.ts'`
  When the rule runs with --fix over a function that takes a `RouterConfig` parameter
  Then it reports `autoServiceImport` at 2:1 and the import is `import { type RouterConfig, text }`
```
```ts
import { RouterConfig, text } from './config.ts';
export const read = (c: RouterConfig) => text(c);
```
```ts
import { type RouterConfig, text } from './config.ts';
export const read = (c: RouterConfig) => text(c);
```

```gherkin
@rule:migrate-services @fix:none @phase3 @T-1310
Scenario: an imported class that is still used as a value stays a value import (exceptional)
  Given the option `{ serviceImports: ['RouterConfig'] }`
  And a file that reads `RouterConfig` as a value
  When the rule runs
  Then there is no report
```
```ts
import { RouterConfig } from './config.ts';
export const tag = RouterConfig;
```

```gherkin
@rule:migrate-services @fix:none @phase3 @T-1310
Scenario: type imports, unlisted imports and a file without hints are left alone
  Given `import type { RouterConfig }`, `import { type RouterConfig }`, an import that the option does not list, and `Delivery.alb` in a file whose options are empty
  When the rule runs
  Then there is no report (the rule never reads other files)
```
```ts
import type { RouterConfig } from './config.ts';
import { type Secrets } from './secrets.ts';
import { Delivery } from './delivery.ts';
export const live = Delivery.alb;
```

```gherkin
@rule:migrate-services @fix:none @phase3 @T-1310
Scenario: a constant name that the file declares itself, a computed member, an unlisted member and a default import are left alone (exceptional)
  Given the options `{ staticLayerImports: ['Delivery.alb:Delivery'], serviceImports: [] }`
  And `const deliveryAlb = mine;`, `Delivery['alb']`, `Delivery.other` and a default import named `Fallback` with the same hint
  When the rule runs
  Then there is no report
```
```ts
import { Delivery } from './delivery.ts';
import Fallback from './fallback.ts';
const deliveryAlb = mine;
export const a = Delivery.alb;
export const b = Delivery['alb'];
export const c = Delivery.other;
export const d = Fallback.alb;
```

```gherkin
@rule:migrate-services @fix:none @phase3 @T-1310 @map:Context.Service
Scenario: a class that cannot be rewritten keeps its static uses
  Given a service class with a static member that is not a layer and a use of that member
  When the rule runs
  Then it reports `fallbackServiceMember` only and the text does not change
```
```ts
class Clockwork extends Context.Service<Clockwork, ClockShape>()('k') {
  static readonly zero = 0;
}
export const z = Clockwork.zero;
```

```gherkin
@rule:migrate-services @fix:none @phase3 @T-1310
Scenario: the hint options accept lists of strings and reject anything else
  Given `{ staticLayerImports: ['Delivery.alb:Delivery'] }`, `{ serviceImports: ['Delivery'] }` and both together
  When the rule is configured
  Then the host accepts each of them
  And a string, a non-string entry and an unknown key are rejected with a configuration error for the rule schema
```
```ts
// options only
```
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';

// The scenarios omit imports; the Background lists what is imported from effect. This header is prepended to
// code and output of the cases that need it (reports then sit one line lower). Imports are not edited by the
// rule (D-YE-06), so the header is identical in the output.
const HEADER = "import { Context, Effect, Layer, ManagedRuntime } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-services] already migrated',
    code: withHeader(
      lines(
        'export interface RouterLog { readonly emit: (e: LogEntry) => void }',
        'const rt = wire({ routerLog: () => impl });',
      ),
    ),
  },
  {
    name: '[migrate-services] a class that extends an unrelated Service',
    code: withHeader("class A extends Service<A>()('x') {}"),
  },
  {
    name: '[migrate-services] a runPromise method of an object that is not a managed runtime from effect',
    code: withHeader('client.runPromise(x);'),
  },
  {
    name: '[migrate-services] an R argument that is already a keyed deps object or never',
    code: withHeader(
      lines(
        "import type { Store } from './store.ts';",
        'export const a = (id: string): Op<Item, NotFound, { store: Store }> => impl(id);',
        'export const b = (id: string): Op<Item, NotFound, never> => impl(id);',
      ),
    ),
  },
  {
    name: '[migrate-services] an imported factory result that never calls dispose is not a runtime handle',
    code: withHeader(
      lines(
        "import { makeClient } from './client.ts';",
        'export async function check(x: Job) {',
        '  const c = makeClient();',
        '  return c.runPromise(x);',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1310] an imported class that is still used as a value stays a value import',
    options: [{ serviceImports: ['RouterConfig'] }],
    code: withHeader(
      lines("import { RouterConfig } from './config.ts';", 'export const tag = RouterConfig;'),
    ),
  },
  {
    name: '[migrate-services] [T-1310] type imports, unlisted imports and a file without hints are left alone',
    code: withHeader(
      lines(
        "import type { RouterConfig } from './config.ts';",
        "import { type Secrets } from './secrets.ts';",
        "import { Delivery } from './delivery.ts';",
        'export const live = Delivery.alb;',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1310] a listed type import and an unlisted value import are not touched',
    options: [{ serviceImports: ['RouterConfig'] }],
    code: withHeader(
      lines(
        "import { type RouterConfig } from './config.ts';",
        "import { Secrets } from './secrets.ts';",
        'export const s = (c: RouterConfig) => Secrets.of(c);',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1310] a declared constant name, a computed member, an unlisted member and a default import are left alone',
    options: [{ staticLayerImports: ['Delivery.alb:Delivery', 'Fallback.alb:Fallback'] }],
    code: withHeader(
      lines(
        "import { Delivery } from './delivery.ts';",
        "import Fallback from './fallback.ts';",
        'const deliveryAlb = mine;',
        'export const a = Delivery.alb;',
        "export const b = Delivery['alb'];",
        'export const c = Delivery.other;',
        'export const d = Fallback.alb;',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1310] malformed hint entries are ignored',
    options: [
      {
        staticLayerImports: [
          'Delivery',
          'Delivery.alb',
          ':Delivery',
          'Delivery.alb:',
          'alb:Delivery',
        ],
        serviceImports: [''],
      },
    ],
    code: withHeader(
      lines("import { Delivery } from './delivery.ts';", 'export const live = Delivery.alb;'),
    ),
  },
];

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
  {
    name: '[migrate-services] the shape is a named type',
    code: withHeader(
      "class RouterConfig extends Context.Service<RouterConfig, RouterSettings>()('k') {}",
    ),
    errors: [report('autoServiceInterface')],
    output: withHeader('type RouterConfig = RouterSettings;'),
  },
  {
    name: '[migrate-services] the key string that differs from the class name is dropped',
    code: withHeader("class A extends Context.Service<A, S>()('pkg/Other') {}"),
    errors: [report('autoServiceInterface')],
    output: withHeader('type A = S;'),
  },
  {
    name: '[migrate-services] the older Context.Tag spelling',
    code: withHeader(
      "class Db extends Context.Tag('Db')<Db, { readonly query: (q: string) => Promise<Row[]> }>() {}",
    ),
    errors: [report('autoServiceInterface')],
    output: withHeader('interface Db { readonly query: (q: string) => Promise<Row[]> }'),
  },
  {
    name: '[migrate-services] a generic service class keeps its type parameters',
    code: withHeader("class Repo<T> extends Context.Service<Repo<T>, RepoShape<T>>()('r') {}"),
    errors: [report('autoServiceInterface')],
    output: withHeader('type Repo<T> = RepoShape<T>;'),
  },
  {
    name: '[migrate-services] a doc comment above the class stays above the declaration',
    code: withHeader(
      lines(
        '// Port over Secrets Manager.',
        "class SecretStore extends Context.Service<SecretStore, SecretStoreShape>()('k') {}",
      ),
    ),
    errors: [report('autoServiceInterface')],
    output: withHeader(
      lines('// Port over Secrets Manager.', 'type SecretStore = SecretStoreShape;'),
    ),
  },
  {
    name: '[migrate-services] Context.GenericTag becomes a type alias',
    code: withHeader("const Db = Context.GenericTag<DbShape>('Db');"),
    errors: [report('autoServiceInterface')],
    output: withHeader('type Db = DbShape;'),
  },
  {
    name: '[migrate-services] Context.Reference becomes a type alias plus an entry for its default',
    code: withHeader(
      "class Level extends Context.Reference<Level, number>()('Level', { defaultValue: () => 1 }) {}",
    ),
    errors: [report('autoServiceInterface')],
    output: withHeader(
      lines('type Level = number;', 'export const levelDefault = { level: () => 1 };'),
    ),
  },
  {
    name: '[migrate-services] Layer.succeed becomes a factory entry',
    code: withHeader('const logLayer = Layer.succeed(RouterLog, impl);'),
    errors: [report('autoLayerEntry')],
    output: withHeader('const logLayer = { routerLog: () => impl };'),
  },
  {
    name: '[migrate-services] Layer.sync builds the value lazily',
    code: withHeader('const tableLayer = Layer.sync(LifecycleTable, () => makeTable());'),
    errors: [report('autoLayerEntry')],
    output: withHeader('const tableLayer = { lifecycleTable: () => makeTable() };'),
  },
  {
    name: '[migrate-services] Layer.effect with a try effect becomes a factory with a typed build failure',
    code: withHeader(
      'const configLayer = Layer.effect(RouterConfig, airlock({ classify: toInvalid })(() => readConfig(env)));',
    ),
    errors: [report('autoLayerEntry')],
    output: withHeader(
      'const configLayer = { routerConfig: () => airlock({ classify: toInvalid })(() => readConfig(env)) };',
    ),
  },
  {
    name: '[migrate-services] mergeAll and provideMerge become spreads of factory maps',
    code: withHeader(
      lines(
        'const all = Layer.provideMerge(Layer.mergeAll(a, b), c);',
        'const pair = Layer.merge(d, e);',
      ),
    ),
    errors: [report('autoLayerMerge'), report('autoLayerMerge')],
    output: withHeader(lines('const all = { ...a, ...b, ...c };', 'const pair = { ...d, ...e };')),
  },
  {
    name: '[migrate-services] ManagedRuntime and runtime.runPromise become wire and a hoisted run',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'const rt = ManagedRuntime.make(layer);',
        'export const handler = (e: Ev) => rt.runPromise(route(e));',
      ),
    ),
    errors: [report('autoManagedRuntime')],
    output: withHeader(
      lines(
        'const rt = wire(layer, { retryFailedBuild: false });',
        "export const handler = (e: Ev) => run(op('sample_L3')(async ({ use }) => use(provide(route(e), await use(rt.deps)))), {}).then(unwrap);",
      ),
    ),
  },
  {
    name: '[migrate-services] runtime.dispose becomes async disposal of the handle',
    code: withHeader(
      lines(
        'const rt = ManagedRuntime.make(layer);',
        'export async function shutdown() {',
        '  await rt.dispose();',
        '}',
      ),
    ),
    errors: [report('autoManagedRuntime')],
    output: withHeader(
      lines(
        'const rt = wire(layer, { retryFailedBuild: false });',
        'export async function shutdown() {',
        '  await rt[Symbol.asyncDispose]();',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-services] a service class with a static layer member',
    code: withHeader(
      lines(
        "class Delivery extends Context.Service<Delivery, { readonly send: (r: Req) => Effect.Effect<Out> }>()('k') {",
        '  static readonly alb = Layer.effect(this, Effect.gen(function* () {',
        '    const config = yield* RouterConfig;',
        '    return { send: (r: Req) => sendThroughAlb(config, r) };',
        '  }));',
        '}',
      ),
    ),
    errors: [report('autoServiceFactory')],
    output: withHeader(
      lines(
        'interface Delivery { readonly send: (r: Req) => Effect.Effect<Out> }',
        'export const deliveryAlb = {',
        '  delivery: () => Effect.gen(function* () {',
        '    const config = yield* RouterConfig;',
        '    return { send: (r: Req) => sendThroughAlb(config, r) };',
        '  }),',
        '};',
      ),
    ),
  },
  {
    name: '[migrate-services] curried Layer.succeed(Tag)(impl) becomes a factory entry',
    code: withHeader('const storeLayer = Layer.succeed(Store)(impl);'),
    errors: [reportAt('autoLayerEntry', 2, 20)],
    output: withHeader('const storeLayer = { store: () => impl };'),
  },
  {
    name: '[migrate-services] curried Layer.succeed with an object literal wraps the value in parentheses',
    code: withHeader('const storeLayer = Layer.succeed(Store)({ load: (id) => fetchItem(id) });'),
    errors: [reportAt('autoLayerEntry', 2, 20)],
    output: withHeader(
      'const storeLayer = { store: (): Store => ({ load: (id) => fetchItem(id) }) };',
    ),
  },
  {
    name: '[migrate-services] ManagedRuntime over mergeAll of one call becomes wire over a spread',
    code: withHeader(
      'export const makeRuntime = () => ManagedRuntime.make(Layer.mergeAll(makeStoreLayer(fetchItem)));',
    ),
    errors: [reportAt('autoManagedRuntime', 2, 34)],
    output: withHeader(
      'export const makeRuntime = () => wire({ ...makeStoreLayer(fetchItem) }, { retryFailedBuild: false });',
    ),
  },
  {
    name: '[migrate-services] ManagedRuntime over an already merged map becomes wire',
    code: withHeader(
      'export const makeRuntime = () => ManagedRuntime.make({ ...makeStoreLayer(fetchItem) });',
    ),
    errors: [reportAt('autoManagedRuntime', 2, 34)],
    output: withHeader(
      'export const makeRuntime = () => wire({ ...makeStoreLayer(fetchItem) }, { retryFailedBuild: false });',
    ),
  },
  {
    name: '[migrate-services] Layer types and scoped layers',
    code: withHeader(
      lines(
        'export function services(): Layer.Layer<RouterServices, ConfigInvalid> { return build(); }',
        'const l = Layer.scoped(Svc, acquire);',
      ),
    ),
    errors: [report('fallbackLayer'), report('fallbackLayer')],
    output: null,
  },
  {
    name: '[migrate-services] a static member that is not a layer',
    code: withHeader(
      lines(
        "class Clockwork extends Context.Service<Clockwork, ClockShape>()('k') {",
        '  static readonly zero = 0;',
        '}',
      ),
    ),
    errors: [report('fallbackServiceMember')],
    output: null,
  },
  {
    name: '[migrate-services] a service declared in the file and named as the R of an effect type becomes a keyed deps object',
    code: withHeader(
      lines(
        "class Store extends Context.Service<Store, StoreShape>()('k') {}",
        'export const load = (id: string): Effect.Effect<Item, NotFound, Store> => impl(id);',
      ),
    ),
    errors: [reportAt('autoServiceInterface', 2, 7), reportAt('autoServiceDeps', 3, 65)],
    output: withHeader(
      lines(
        'type Store = StoreShape;',
        'export const load = (id: string): Effect.Effect<Item, NotFound, { store: Store }> => impl(id);',
      ),
    ),
  },
  {
    name: '[migrate-services] an imported service named as the R of an op type becomes a keyed deps object and a type-only import',
    code: withHeader(
      lines(
        "import { Store } from './store.ts';",
        'export const load = (id: string): Op<Item, NotFound, Store> => impl(id);',
      ),
    ),
    errors: [reportAt('autoServiceDeps', 3, 54)],
    output: withHeader(
      lines(
        "import type { Store } from './store.ts';",
        'export const load = (id: string): Op<Item, NotFound, { store: Store }> => impl(id);',
      ),
    ),
  },
  {
    name: '[migrate-services] a single-service Layer return type becomes the factory map type',
    code: withHeader(
      lines(
        'export function makeStoreLayer(f: Fetch): Layer.Layer<Store> {',
        '  return Layer.succeed(Store)({ load: (id) => f(id) });',
        '}',
      ),
    ),
    errors: [reportAt('autoLayerType', 2, 43), reportAt('autoLayerEntry', 3, 10)],
    output: withHeader(
      lines(
        'export function makeStoreLayer(f: Fetch): { store: () => Store } {',
        '  return { store: (): Store => ({ load: (id) => f(id) }) };',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-services] runPromise and dispose in statement position are rewritten, not only arrow bodies',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'const rt = ManagedRuntime.make(layer);',
        'export async function check(ids: string[]) {',
        '  const out = await rt.runPromise(handler(ids));',
        '  await rt.dispose();',
        '  return out;',
        '}',
      ),
    ),
    errors: [reportAt('autoManagedRuntime', 2, 12)],
    output: withHeader(
      lines(
        'const rt = wire(layer, { retryFailedBuild: false });',
        'export async function check(ids: string[]) {',
        "  const out = unwrap(await run(op('sample_L4')(async ({ use }) => use(provide(handler(ids), await use(rt.deps)))), {}));",
        '  await rt[Symbol.asyncDispose]();',
        '  return out;',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-services] a runtime handed out by a factory function of the file is still a managed runtime for its consumers',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'const makeRuntime = () => ManagedRuntime.make(layer);',
        'export async function check(ids: string[]) {',
        '  const rt = makeRuntime();',
        '  const out = await rt.runPromise(handler(ids));',
        '  await rt.dispose();',
        '  return out;',
        '}',
      ),
    ),
    errors: [reportAt('autoManagedRuntime', 2, 27)],
    output: withHeader(
      lines(
        'const makeRuntime = () => wire(layer, { retryFailedBuild: false });',
        'export async function check(ids: string[]) {',
        '  const rt = makeRuntime();',
        "  const out = unwrap(await run(op('sample_L5')(async ({ use }) => use(provide(handler(ids), await use(rt.deps)))), {}));",
        '  await rt[Symbol.asyncDispose]();',
        '  return out;',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-services] a layer function whose result is provided as deps in the same file returns the plain service value',
    code: withHeader(
      lines(
        'export function makeStoreLayer(f: Fetch): Layer.Layer<Store> {',
        '  return Layer.succeed(Store)({ load: (id) => f(id) });',
        '}',
        'export const check = Effect.provide(program, makeStoreLayer(f));',
      ),
    ),
    errors: [reportAt('autoLayerType', 2, 43), reportAt('autoLayerEntry', 3, 10)],
    output: withHeader(
      lines(
        'export function makeStoreLayer(f: Fetch): { store: Store } {',
        '  return { store: { load: (id) => f(id) } };',
        '}',
        'export const check = Effect.provide(program, makeStoreLayer(f));',
      ),
    ),
  },
  {
    name: '[migrate-services] a layer constant provided as deps in the same file holds the plain service value',
    code: withHeader(
      lines(
        'const okStore = Layer.succeed(Store)({ load: (id) => f(id) });',
        'export const check = Effect.provide(program, okStore);',
      ),
    ),
    errors: [reportAt('autoLayerEntry', 2, 17)],
    output: withHeader(
      lines(
        'const okStore = { store: { load: (id) => f(id) } };',
        'export const check = Effect.provide(program, okStore);',
      ),
    ),
  },
  {
    name: '[migrate-services] a runtime handle from an imported factory function is consumed through the wire handle',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        "import { makeRuntime } from './app.ts';",
        'export async function check(ids: string[]) {',
        '  const rt = makeRuntime(items);',
        '  const out = await rt.runPromise(handler(ids));',
        '  await rt.dispose();',
        '  return out;',
        '}',
      ),
    ),
    errors: [reportAt('autoManagedRuntime', 5, 21)],
    output: withHeader(
      lines(
        "import { makeRuntime } from './app.ts';",
        'export async function check(ids: string[]) {',
        '  const rt = makeRuntime(items);',
        "  const out = unwrap(await run(op('sample_L5')(async ({ use }) => use(provide(handler(ids), await use(rt.deps)))), {}));",
        '  await rt[Symbol.asyncDispose]();',
        '  return out;',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-services] a listed layer function returns the plain service value though the file never provides it',
    options: [{ providedDepsExports: ['makeStoreLayer'] }],
    code: withHeader(
      lines(
        'export function makeStoreLayer(f: Fetch): Layer.Layer<Store> {',
        '  return Layer.succeed(Store)({ load: (id) => f(id) });',
        '}',
      ),
    ),
    errors: [reportAt('autoLayerType', 2, 43), reportAt('autoLayerEntry', 3, 10)],
    output: withHeader(
      lines(
        'export function makeStoreLayer(f: Fetch): { store: Store } {',
        '  return { store: { load: (id) => f(id) } };',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-services] a listed layer constant holds the plain service value',
    options: [{ providedDepsExports: ['storeLayer'] }],
    code: withHeader('export const storeLayer = Layer.succeed(Store)({ load: (id) => f(id) });'),
    errors: [reportAt('autoLayerEntry', 2, 27)],
    output: withHeader('export const storeLayer = { store: { load: (id) => f(id) } };'),
  },
  ...[
    { label: 'an empty list', options: [{ providedDepsExports: [] }] },
    { label: 'an unrelated list', options: [{ providedDepsExports: ['otherLayer'] }] },
  ].map(({ label, options }): InvalidCase => ({
    name: `[migrate-services] ${label} leaves the layer function a factory thunk`,
    options,
    code: withHeader(
      lines(
        'export function makeStoreLayer(f: Fetch): Layer.Layer<Store> {',
        '  return Layer.succeed(Store)({ load: (id) => f(id) });',
        '}',
      ),
    ),
    errors: [reportAt('autoLayerType', 2, 43), reportAt('autoLayerEntry', 3, 10)],
    output: withHeader(
      lines(
        'export function makeStoreLayer(f: Fetch): { store: () => Store } {',
        '  return { store: (): Store => ({ load: (id) => f(id) }) };',
        '}',
      ),
    ),
  })),
  {
    name: '[migrate-services] a listed layer built by an op keeps the factory thunk',
    options: [{ providedDepsExports: ['storeLayer'] }],
    code: withHeader('export const storeLayer = Layer.effect(Store)(make);'),
    errors: [reportAt('autoLayerEntry', 2, 27)],
    output: withHeader('export const storeLayer = { store: () => make };'),
  },
  {
    name: '[migrate-services] [T-1270] a listed plain deps call merged into a runtime becomes a factory entry',
    options: [{ plainDepsImports: ['makeStoreLayer:Store'] }],
    code: withHeader(
      'export const makeRuntime = () => ManagedRuntime.make(Layer.mergeAll(makeStoreLayer(fetchItem)));',
    ),
    errors: [reportAt('autoManagedRuntime', 2, 34)],
    output: withHeader(
      'export const makeRuntime = () => wire({ store: () => makeStoreLayer(fetchItem).store }, { retryFailedBuild: false });',
    ),
  },
  {
    name: '[migrate-services] [T-1270] a listed plain deps call that is the runtime layer itself becomes a factory map',
    options: [{ plainDepsImports: ['makeStoreLayer:Store'] }],
    code: withHeader(
      'export const makeRuntime = () => ManagedRuntime.make(makeStoreLayer(fetchItem));',
    ),
    errors: [reportAt('autoManagedRuntime', 2, 34)],
    output: withHeader(
      'export const makeRuntime = () => wire({ store: () => makeStoreLayer(fetchItem).store }, { retryFailedBuild: false });',
    ),
  },
  {
    name: '[migrate-services] [T-1270] a listed constant in a plain merge becomes an entry next to the spread of a normal layer',
    options: [{ plainDepsImports: ['storeDeps:SQSClient'] }],
    code: withHeader('export const all = Layer.mergeAll(storeDeps, logLayer);'),
    errors: [reportAt('autoLayerMerge', 2, 20)],
    output: withHeader('export const all = { sqsClient: () => storeDeps.sqsClient, ...logLayer };'),
  },
  ...[
    { label: 'an unlisted name', options: [{ plainDepsImports: ['otherLayer:Other'] }] },
    { label: 'an empty list', options: [{ plainDepsImports: [] }] },
    { label: 'an entry without a service', options: [{ plainDepsImports: ['makeStoreLayer'] }] },
  ].map(({ label, options }): InvalidCase => ({
    name: `[migrate-services] [T-1270] ${label} keeps the spread of the merged call`,
    options,
    code: withHeader(
      'export const makeRuntime = () => ManagedRuntime.make(Layer.mergeAll(makeStoreLayer(fetchItem)));',
    ),
    errors: [reportAt('autoManagedRuntime', 2, 34)],
    output: withHeader(
      'export const makeRuntime = () => wire({ ...makeStoreLayer(fetchItem) }, { retryFailedBuild: false });',
    ),
  })),
  {
    name: '[migrate-services] [T-1310] a use of a static layer in the class file becomes the factory constant',
    code: withHeader(
      lines(
        "class Delivery extends Context.Service<Delivery, { readonly send: (r: Req) => Out }>()('k') {",
        '  static readonly alb = Layer.sync(this, makeAlb);',
        '}',
        'export const live = Delivery.alb;',
      ),
    ),
    errors: [report('autoServiceFactory'), reportAt('autoStaticLayerUse', 5, 21)],
    output: withHeader(
      lines(
        'interface Delivery { readonly send: (r: Req) => Out }',
        'export const deliveryAlb = {',
        '  delivery: makeAlb,',
        '};',
        'export const live = deliveryAlb;',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1310] every static layer of the class gets its own constant name and every use is rewritten',
    code: withHeader(
      lines(
        "class Discovery extends Context.Service<Discovery, DiscoveryShape>()('k') {",
        '  static readonly layer = Layer.sync(this, makeDiscovery);',
        '  static readonly fake = Layer.succeed(this, stub);',
        '}',
        'export const prod = [Discovery.layer];',
        'export const test = [Discovery.fake, Discovery.layer];',
      ),
    ),
    errors: [
      report('autoServiceFactory'),
      reportAt('autoStaticLayerUse', 6, 22),
      reportAt('autoStaticLayerUse', 7, 22),
      reportAt('autoStaticLayerUse', 7, 38),
    ],
    output: withHeader(
      lines(
        'type Discovery = DiscoveryShape;',
        'export const discoveryLayer = {',
        '  discovery: makeDiscovery,',
        '};',
        'export const discoveryFake = {',
        '  discovery: () => stub,',
        '};',
        'export const prod = [discoveryLayer];',
        'export const test = [discoveryFake, discoveryLayer];',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1310] an imported static layer becomes the constant, the import gets it and the class import becomes a type',
    options: [{ staticLayerImports: ['Delivery.alb:Delivery'], serviceImports: ['Delivery'] }],
    code: withHeader(
      lines(
        "import { Delivery, makeRequest } from './delivery.ts';",
        'export const live = Delivery.alb;',
      ),
    ),
    errors: [reportAt('autoServiceImport', 2, 1), reportAt('autoStaticLayerUse', 3, 21)],
    output: withHeader(
      lines(
        "import { type Delivery, makeRequest, deliveryAlb } from './delivery.ts';",
        'export const live = deliveryAlb;',
      ),
    ),
    // T-1390: the next pass drops the type specifier that nothing names any more.
    followUp: true,
  },
  {
    name: '[migrate-services] [T-1310] a renamed import is read through its alias and keeps the alias in the type specifier',
    options: [{ staticLayerImports: ['Post.alb:Delivery'], serviceImports: ['Post'] }],
    code: withHeader(
      lines("import { Delivery as Post } from './delivery.ts';", 'export const live = Post.alb;'),
    ),
    errors: [reportAt('autoServiceImport', 2, 1), reportAt('autoStaticLayerUse', 3, 21)],
    output: withHeader(
      lines(
        "import { type Delivery as Post, deliveryAlb } from './delivery.ts';",
        'export const live = deliveryAlb;',
      ),
    ),
    // T-1390: the next pass drops the type specifier that nothing names any more.
    followUp: true,
  },
  {
    name: '[migrate-services] [T-1310] two classes of one import are both handled in one edit of the declaration',
    options: [
      {
        staticLayerImports: ['Delivery.alb:Delivery', 'Discovery.layer:Discovery'],
        serviceImports: ['Delivery', 'Discovery'],
      },
    ],
    code: withHeader(
      lines(
        "import { Delivery, Discovery } from './services.ts';",
        'export const live = [Delivery.alb, Discovery.layer];',
      ),
    ),
    errors: [
      reportAt('autoServiceImport', 2, 1),
      reportAt('autoStaticLayerUse', 3, 22),
      reportAt('autoStaticLayerUse', 3, 36),
    ],
    output: withHeader(
      lines(
        "import { type Delivery, type Discovery, deliveryAlb, discoveryLayer } from './services.ts';",
        'export const live = [deliveryAlb, discoveryLayer];',
      ),
    ),
    // T-1390: the next pass drops the type specifier that nothing names any more.
    followUp: true,
  },
  {
    name: '[migrate-services] [T-1310] the constant is already imported, so only the use and the type specifier change',
    options: [{ staticLayerImports: ['Delivery.alb:Delivery'], serviceImports: ['Delivery'] }],
    code: withHeader(
      lines(
        "import { Delivery, deliveryAlb } from './delivery.ts';",
        'export const live = Delivery.alb;',
      ),
    ),
    errors: [reportAt('autoServiceImport', 2, 1), reportAt('autoStaticLayerUse', 3, 21)],
    output: withHeader(
      lines(
        "import { type Delivery, deliveryAlb } from './delivery.ts';",
        'export const live = deliveryAlb;',
      ),
    ),
    // T-1390: the next pass drops the type specifier that nothing names any more.
    followUp: true,
  },
  {
    name: '[migrate-services] [T-1310] a class that is still read as a value keeps its value import and only gains the constant',
    options: [{ staticLayerImports: ['Delivery.alb:Delivery'], serviceImports: ['Delivery'] }],
    code: withHeader(
      lines(
        "import { Delivery } from './delivery.ts';",
        'export const live = Delivery.alb;',
        'export const tag = Delivery.tag;',
      ),
    ),
    errors: [reportAt('autoServiceImport', 2, 1), reportAt('autoStaticLayerUse', 3, 21)],
    output: withHeader(
      lines(
        "import { Delivery, deliveryAlb } from './delivery.ts';",
        'export const live = deliveryAlb;',
        'export const tag = Delivery.tag;',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1310] an earlier pass already wrote the type specifier, the use is still rewritten and the constant added',
    options: [{ staticLayerImports: ['Delivery.alb:Delivery'], serviceImports: ['Delivery'] }],
    code: withHeader(
      lines("import { type Delivery } from './delivery.ts';", 'export const live = Delivery.alb;'),
    ),
    errors: [reportAt('autoServiceImport', 2, 1), reportAt('autoStaticLayerUse', 3, 21)],
    output: withHeader(
      lines(
        "import { type Delivery, deliveryAlb } from './delivery.ts';",
        'export const live = deliveryAlb;',
      ),
    ),
    // T-1390: the next pass drops the type specifier that nothing names any more.
    followUp: true,
  },
  {
    name: '[migrate-services] [T-1310] an imported service class that is only named in types becomes a type import',
    options: [{ serviceImports: ['RouterConfig'] }],
    code: withHeader(
      lines(
        "import { RouterConfig, text } from './config.ts';",
        'export const read = (c: RouterConfig) => text(c);',
      ),
    ),
    errors: [reportAt('autoServiceImport', 2, 1)],
    output: withHeader(
      lines(
        "import { type RouterConfig, text } from './config.ts';",
        'export const read = (c: RouterConfig) => text(c);',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1310] a class that cannot be rewritten keeps its static uses',
    code: withHeader(
      lines(
        "class Clockwork extends Context.Service<Clockwork, ClockShape>()('k') {",
        '  static readonly zero = 0;',
        '}',
        'export const z = Clockwork.zero;',
      ),
    ),
    errors: [report('fallbackServiceMember')],
    output: null,
  },
  {
    name: '[migrate-services] a runPromise that cannot be hoisted is named in its then form too',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'const rt = ManagedRuntime.make(layer);',
        'export function start(ids: string[]) {',
        '  return rt.runPromise(handler(ids));',
        '}',
      ),
    ),
    errors: [report('autoManagedRuntime')],
    output: withHeader(
      lines(
        'const rt = wire(layer, { retryFailedBuild: false });',
        'export function start(ids: string[]) {',
        "  return run(op('sample_L4')(async ({ use }) => use(provide(handler(ids), await use(rt.deps)))), {}).then(unwrap);",
        '}',
      ),
    ),
  },
  {
    name: '[migrate-services] a site name the operand already mentions gets the Op suffix',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'const rt = ManagedRuntime.make(layer);',
        'export const handler = (e: Ev) => rt.runPromise(sample_L3);',
      ),
    ),
    errors: [report('autoManagedRuntime')],
    output: withHeader(
      lines(
        'const rt = wire(layer, { retryFailedBuild: false });',
        "export const handler = (e: Ev) => run(op('sample_L3Op')(async ({ use }) => use(provide(sample_L3, await use(rt.deps)))), {}).then(unwrap);",
      ),
    ),
  },
  {
    name: '[migrate-services] an operand that uses this keeps the arrow and is named (exceptional)',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'const rt = ManagedRuntime.make(layer);',
        'export const handler = (e: Ev) => rt.runPromise(this.route(e));',
      ),
    ),
    errors: [report('autoManagedRuntime')],
    output: withHeader(
      lines(
        'const rt = wire(layer, { retryFailedBuild: false });',
        "export const handler = (e: Ev) => run(op('sample_L3')(async ({ use }) => use(provide(this.route(e), await use(rt.deps)))), {}).then(unwrap);",
      ),
    ),
  },
  {
    name: '[migrate-services] an awaited runPromise statement is unwrapped in place and no hand-written kind check is left',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'const rt = ManagedRuntime.make(layer);',
        'export async function warm(ids: string[]) {',
        '  await rt.runPromise(handler(ids));',
        '}',
      ),
    ),
    errors: [report('autoManagedRuntime')],
    output: withHeader(
      lines(
        'const rt = wire(layer, { retryFailedBuild: false });',
        'export async function warm(ids: string[]) {',
        "  unwrap(await run(op('sample_L4')(async ({ use }) => use(provide(handler(ids), await use(rt.deps)))), {}));",
        '}',
      ),
    ),
  },
  {
    name: '[migrate-services] a runPromise that is returned without await in an async function keeps the promise and unwraps with then (exceptional)',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'const rt = ManagedRuntime.make(layer);',
        'export async function start(ids: string[]) {',
        '  return rt.runPromise(handler(ids));',
        '}',
      ),
    ),
    errors: [report('autoManagedRuntime')],
    output: withHeader(
      lines(
        'const rt = wire(layer, { retryFailedBuild: false });',
        'export async function start(ids: string[]) {',
        "  return run(op('sample_L4')(async ({ use }) => use(provide(handler(ids), await use(rt.deps)))), {}).then(unwrap);",
        '}',
      ),
    ),
  },
];

runRuleCases(
  'migrate-services',
  migrateServicesRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('migrate-services options', () => {
  const NAME = 'migrate-services';
  it('[T-1187] accepts no option, an empty object and a list of export names', () => {
    expect(acceptsOptions(NAME, migrateServicesRule, [])).toBe(true);
    expect(acceptsOptions(NAME, migrateServicesRule, [{}])).toBe(true);
    expect(acceptsOptions(NAME, migrateServicesRule, [{ providedDepsExports: [] }])).toBe(true);
    expect(
      acceptsOptions(NAME, migrateServicesRule, [{ providedDepsExports: ['makeStoreLayer'] }]),
    ).toBe(true);
  });
  it('[T-1187] rejects a string, a non-string entry and an unknown key', () => {
    expect(
      acceptsOptions(NAME, migrateServicesRule, [{ providedDepsExports: 'makeStoreLayer' }]),
    ).toBe(false);
    expect(acceptsOptions(NAME, migrateServicesRule, [{ providedDepsExports: [1] }])).toBe(false);
    expect(acceptsOptions(NAME, migrateServicesRule, [{ provided: [] }])).toBe(false);
  });
});

describe('migrate-services plain deps option', () => {
  const NAME = 'migrate-services';
  it('[T-1270] accepts a list of plain deps imports, an empty list and both options together', () => {
    expect(
      acceptsOptions(NAME, migrateServicesRule, [{ plainDepsImports: ['makeStoreLayer:Store'] }]),
    ).toBe(true);
    expect(acceptsOptions(NAME, migrateServicesRule, [{ plainDepsImports: [] }])).toBe(true);
    expect(
      acceptsOptions(NAME, migrateServicesRule, [
        { providedDepsExports: ['makeStoreLayer'], plainDepsImports: ['mk:Store'] },
      ]),
    ).toBe(true);
  });
  it('[T-1270] rejects a string and a non-string entry', () => {
    expect(
      acceptsOptions(NAME, migrateServicesRule, [{ plainDepsImports: 'makeStoreLayer:Store' }]),
    ).toBe(false);
    expect(acceptsOptions(NAME, migrateServicesRule, [{ plainDepsImports: [1] }])).toBe(false);
  });
});

describe('migrate-services static member options', () => {
  const NAME = 'migrate-services';
  it('[T-1310] accepts lists of strings for both hint options and an empty list', () => {
    expect(
      acceptsOptions(NAME, migrateServicesRule, [
        { staticLayerImports: ['Delivery.alb:Delivery'] },
      ]),
    ).toBe(true);
    expect(acceptsOptions(NAME, migrateServicesRule, [{ serviceImports: ['Delivery'] }])).toBe(
      true,
    );
    expect(
      acceptsOptions(NAME, migrateServicesRule, [{ staticLayerImports: [], serviceImports: [] }]),
    ).toBe(true);
  });
  it('[T-1310] rejects a string, a non-string entry and an unknown key', () => {
    expect(
      acceptsOptions(NAME, migrateServicesRule, [{ staticLayerImports: 'Delivery.alb:Delivery' }]),
    ).toBe(false);
    expect(acceptsOptions(NAME, migrateServicesRule, [{ staticLayerImports: [1] }])).toBe(false);
    expect(acceptsOptions(NAME, migrateServicesRule, [{ serviceImports: 'Delivery' }])).toBe(false);
    expect(acceptsOptions(NAME, migrateServicesRule, [{ serviceImports: [null] }])).toBe(false);
    expect(acceptsOptions(NAME, migrateServicesRule, [{ services: [] }])).toBe(false);
  });
});
