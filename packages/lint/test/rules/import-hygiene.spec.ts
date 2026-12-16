import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';
import { migrateResourcesRule } from '../../src/rules/migrate-resources.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const servicesValid: ValidCase[] = [
  {
    name: '[T-1390] a name used only in a typeof query stays a value import',
    options: [{ serviceImports: ['RouterConfig'] }],
    code: lines(
      "import { RouterConfig } from './config.ts';",
      'export type Tag = typeof RouterConfig;',
    ),
  },
  {
    name: '[T-1390] a re-exported name stays',
    options: [{ serviceImports: ['Delivery'] }],
    code: lines("import { Delivery } from './delivery.ts';", 'export { Delivery };'),
  },
  {
    name: '[T-1390] a namespace and a default import stay',
    options: [{ serviceImports: ['Cfg', 'Fallback'] }],
    code: lines(
      "import * as Cfg from './config.ts';",
      "import Fallback from './fallback.ts';",
      'export const n = 1;',
    ),
  },
  {
    name: '[T-1390] an inline type service that is still named in a type stays',
    options: [{ serviceImports: ['RouterConfig'] }],
    code: lines(
      "import { type RouterConfig, text } from './config.ts';",
      'export const read = (c: RouterConfig) => text(c);',
    ),
  },
  {
    name: '[T-1390] an unlisted unused import is not touched',
    options: [{ serviceImports: [] }],
    code: lines("import { Other } from './other.ts';", 'export const n = 1;'),
  },
];

const servicesInvalid: InvalidCase[] = [
  {
    name: '[T-1390] a listed service import that nothing names any more goes',
    options: [{ serviceImports: ['RouterConfig'] }],
    code: lines(
      "import { readConfig, RouterConfig, type RouterSettings } from './config.ts';",
      'export const adapters = { routerConfig: (): RouterSettings => readConfig(1) };',
    ),
    errors: [reportAt('autoServiceImport', 1, 1)],
    output: lines(
      "import { readConfig, type RouterSettings } from './config.ts';",
      'export const adapters = { routerConfig: (): RouterSettings => readConfig(1) };',
    ),
  },
  {
    name: '[T-1390] the type specifier a static rewrite left goes in the next pass',
    options: [
      { staticLayerImports: ['RouterLog.console:RouterLog'], serviceImports: ['RouterLog'] },
    ],
    code: lines(
      "import { type RouterLog, routerLogConsole } from './metrics.ts';",
      'export const layer = { ...routerLogConsole };',
    ),
    errors: [reportAt('autoServiceImport', 1, 1)],
    output: lines(
      "import { routerLogConsole } from './metrics.ts';",
      'export const layer = { ...routerLogConsole };',
    ),
  },
  {
    name: '[T-1390] a multi-line import loses the service and keeps its layout',
    options: [{ serviceImports: ['Delivery'] }],
    code: lines(
      'import {',
      '  Delivery,',
      '  makeRequest,',
      '  type SendOutcome,',
      "} from './delivery.ts';",
      'export const send = (s: SendOutcome) => makeRequest(s);',
    ),
    errors: [reportAt('autoServiceImport', 1, 1)],
    output: lines(
      'import {',
      '  makeRequest,',
      '  type SendOutcome,',
      "} from './delivery.ts';",
      'export const send = (s: SendOutcome) => makeRequest(s);',
    ),
  },
  {
    name: '[T-1390] an import whose only specifier is an unused listed service goes with its line',
    options: [{ serviceImports: ['Delivery'] }],
    code: lines("import { Delivery } from './delivery.ts';", 'export const n = 1;'),
    errors: [reportAt('autoServiceImport', 1, 1)],
    output: 'export const n = 1;',
  },
  {
    name: '[T-1390] the only specifier, named only in types, becomes a top-level type import',
    options: [{ serviceImports: ['SecretStore'] }],
    code: lines(
      "import { SecretStore } from './secrets.ts';",
      'export const live = { secretStore: (): SecretStore => impl };',
    ),
    errors: [reportAt('autoServiceImport', 1, 1)],
    output: lines(
      "import type { SecretStore } from './secrets.ts';",
      'export const live = { secretStore: (): SecretStore => impl };',
    ),
  },
  {
    name: '[T-1390] a service beside inline type specifiers hoists the declaration',
    options: [{ serviceImports: ['LifecycleTable'] }],
    code: lines(
      "import { LifecycleTable, type QueryPage } from './targets.ts';",
      'export const live = { lifecycleTable: (): LifecycleTable => impl };',
      'export const empty: QueryPage = page;',
    ),
    errors: [reportAt('autoServiceImport', 1, 1)],
    output: lines(
      "import type { LifecycleTable, QueryPage } from './targets.ts';",
      'export const live = { lifecycleTable: (): LifecycleTable => impl };',
      'export const empty: QueryPage = page;',
    ),
  },
  {
    name: '[T-1390] a static use rewrite keeps the class as an inline type for one pass',
    options: [{ staticLayerImports: ['Delivery.alb:Delivery'], serviceImports: ['Delivery'] }],
    code: lines(
      "import { Delivery, makeRequest } from './delivery.ts';",
      'export const live = [Delivery.alb, makeRequest];',
    ),
    errors: [reportAt('autoServiceImport', 1, 1), reportAt('autoStaticLayerUse', 2, 22)],
    output: lines(
      "import { type Delivery, makeRequest, deliveryAlb } from './delivery.ts';",
      'export const live = [deliveryAlb, makeRequest];',
    ),
    followUp: true,
  },
  {
    name: '[T-1390] the second pass of a static use rewrite drops the type specifier',
    options: [{ staticLayerImports: ['Delivery.alb:Delivery'], serviceImports: ['Delivery'] }],
    code: lines(
      "import { type Delivery, makeRequest, deliveryAlb } from './delivery.ts';",
      'export const live = [deliveryAlb, makeRequest];',
    ),
    errors: [reportAt('autoServiceImport', 1, 1)],
    output: lines(
      "import { makeRequest, deliveryAlb } from './delivery.ts';",
      'export const live = [deliveryAlb, makeRequest];',
    ),
  },
  {
    name: '[T-1390] the R of an op type hoists an import whose other specifiers are inline types',
    code: lines(
      "import { Store, type Page } from './store.ts';",
      'export const load = (id: string): Op<Page, NotFound, Store> => impl(id);',
    ),
    errors: [reportAt('autoServiceDeps', 2, 54)],
    output: lines(
      "import type { Store, Page } from './store.ts';",
      'export const load = (id: string): Op<Page, NotFound, { store: Store }> => impl(id);',
    ),
  },
];

runRuleCases(
  'migrate-services',
  migrateServicesRule,
  { valid: servicesValid, invalid: servicesInvalid },
  { hosts: ['eslint', 'oxlint'] },
);

const GEN_HEADER = "import { Effect } from 'effect';\n";
const withGenHeader = (code: string): string => `${GEN_HEADER}${code}`;

const genInvalid: InvalidCase[] = [
  {
    name: '[T-1390] a generator that yields the service hoists an import whose other specifiers are inline types',
    code: withGenHeader(
      lines(
        "import { Store, type Page } from './store.ts';",
        'export const load = (id: string) => Effect.gen(function* () {',
        '  const store = yield* Store;',
        '  return yield* store.load(id);',
        '});',
        'export const empty: Page = page;',
      ),
    ),
    errors: [reportAt('autoGen', 3, 37)],
    output: withGenHeader(
      lines(
        "import type { Store, Page } from './store.ts';",
        "export const load = (id: string) => op<{ errors: ErrorOf<ReturnType<Store['load']>>; deps: { store: Store } }>('load')(async ({ use, deps }) => {",
        '  const store = deps.store;',
        '  return await use(store.load(id));',
        '});',
        'export const empty: Page = page;',
      ),
    ),
  },
  {
    name: '[T-1390] two services of one declaration yielded by one generator are rewritten in one edit',
    code: withGenHeader(
      lines(
        "import { Store, Cache } from './services.ts';",
        'export const load = (id: string) => Effect.gen(function* () {',
        '  const store = yield* Store;',
        '  const cache = yield* Cache;',
        '  return yield* store.load(cache.key(id));',
        '});',
      ),
    ),
    errors: [reportAt('autoGen', 3, 37)],
    output: withGenHeader(
      lines(
        "import type { Store, Cache } from './services.ts';",
        "export const load = (id: string) => op<{ errors: ErrorOf<ReturnType<Store['load']>>; deps: { store: Store; cache: Cache } }>('load')(async ({ use, deps }) => {",
        '  const store = deps.store;',
        '  const cache = deps.cache;',
        '  return await use(store.load(cache.key(id)));',
        '});',
      ),
    ),
  },
  {
    name: '[T-1390] a service still read as a value beside a yielded one keeps the inline form',
    code: withGenHeader(
      lines(
        "import { Store, Cache } from './services.ts';",
        'export const load = (id: string) => Effect.gen(function* () {',
        '  const store = yield* Store;',
        '  const cache = yield* Cache;',
        '  return yield* store.load(cache.key(id));',
        '});',
        'export const fallback = Cache.of;',
      ),
    ),
    errors: [reportAt('autoGen', 3, 37)],
    output: withGenHeader(
      lines(
        "import { type Store, Cache } from './services.ts';",
        "export const load = (id: string) => op<{ errors: ErrorOf<ReturnType<Store['load']>>; deps: { store: Store; cache: Cache } }>('load')(async ({ use, deps }) => {",
        '  const store = deps.store;',
        '  const cache = deps.cache;',
        '  return await use(store.load(cache.key(id)));',
        '});',
        'export const fallback = Cache.of;',
      ),
    ),
  },
];

runRuleCases(
  'migrate-gen',
  migrateGenRule,
  { valid: [], invalid: genInvalid },
  { hosts: ['eslint', 'oxlint'] },
);

const RESOURCE_HEADER = "import { Effect } from 'effect';\n";
const withResourceHeader = (code: string): string => `${RESOURCE_HEADER}${code}`;
const RESOURCE_OP = [
  "op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> & Deps<ReturnType<typeof removeDir>> }>('sample_L4')(async ({ use }) => {",
  '  await using dir = await use(resource(makeTemp, async (dir2) => { void await use(settle(shield(removeDir(dir2)))); }));',
  '  return await use(write(dir.value));',
  '});',
];

const resourcesInvalid: InvalidCase[] = [
  {
    name: '[T-1390] a release that replaces the last orElse takes its import along',
    filename: 'src/sample.ts',
    code: withResourceHeader(
      lines(
        "import { op, orElse } from '@better-effect/core';",
        'export const k = op;',
        'Effect.acquireUseRelease(makeTemp, (dir) => write(dir), (dir) => orElse(removeDir(dir), () => undefined));',
      ),
    ),
    errors: [report('autoResource')],
    output: withResourceHeader(
      lines("import { op } from '@better-effect/core';", 'export const k = op;', ...RESOURCE_OP),
    ),
  },
  {
    name: '[T-1390] an orElse still used elsewhere stays',
    filename: 'src/sample.ts',
    code: withResourceHeader(
      lines(
        "import { op, orElse } from '@better-effect/core';",
        'export const k = op;',
        'Effect.acquireUseRelease(makeTemp, (dir) => write(dir), (dir) => orElse(removeDir(dir), () => undefined));',
        'export const again = orElse;',
      ),
    ),
    errors: [report('autoResource')],
    output: withResourceHeader(
      lines(
        "import { op, orElse } from '@better-effect/core';",
        'export const k = op;',
        ...RESOURCE_OP,
        'export const again = orElse;',
      ),
    ),
  },
  {
    name: '[T-1390] an unused import the rewrite never touched stays',
    filename: 'src/sample.ts',
    code: withResourceHeader(
      lines(
        "import { timeout } from '@better-effect/core';",
        'export const n = 1;',
        'Effect.acquireUseRelease(makeTemp, (dir) => write(dir), (dir) => Effect.ignore(removeDir(dir)));',
      ),
    ),
    errors: [report('autoResource')],
    output: withResourceHeader(
      lines(
        "import { timeout } from '@better-effect/core';",
        'export const n = 1;',
        ...RESOURCE_OP,
      ),
    ),
  },
];

runRuleCases(
  'migrate-resources',
  migrateResourcesRule,
  { valid: [], invalid: resourcesInvalid },
  { hosts: ['eslint', 'oxlint'] },
);
