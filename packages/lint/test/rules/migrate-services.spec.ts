import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';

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
        "const rt = wire(layer, { onBuildFailure: 'keep' });",
        "export const handler = (e: Ev) => run(((effect) => op('sample_L3')(async ({ use }) => use(provide(effect, await use(rt)))))(route(e)), {}).then(unwrap);",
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
        "const rt = wire(layer, { onBuildFailure: 'keep' });",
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
        "const rt = wire(layer, { onBuildFailure: 'keep' });",
        'export async function check(ids: string[]) {',
        "  const out = unwrap(await run(((effect) => op('sample_L4')(async ({ use }) => use(provide(effect, await use(rt)))))(handler(ids)), {}));",
        '  await rt[Symbol.asyncDispose]();',
        '  return out;',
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
