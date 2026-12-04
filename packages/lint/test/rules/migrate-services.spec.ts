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
