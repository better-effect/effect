/*
Feature: migrate rules leave no unused or side-effect imports behind (T-1390, router upgrade run 6)
  As a user who runs the codemod on a project with `no-unused-vars` and `no-import-type-side-effects`
  I want the rewritten imports to pass that lint
  So that `pnpm run check` stays green after the upgrade

  @rule:migrate-services @T-1390 @router:test/fixtures.ts:3
  Scenario: a listed service import that nothing names any more goes
    Given the option serviceImports RouterConfig and `import { readConfig, RouterConfig, type RouterSettings } from './config.ts'`
    And an earlier pass rewrote `Layer.succeed(RouterConfig, ...)`, so nothing names RouterConfig
    When the rule runs with --fix
    Then it reports autoServiceImport and the import reads `import { readConfig, type RouterSettings } from './config.ts'`

  @rule:migrate-services @T-1390 @router:src/index.ts:7
  Scenario: the type specifier a static rewrite left goes in the next pass
    Given the option serviceImports RouterLog and `import { type RouterLog, routerLogConsole } from './metrics.ts'` with only `routerLogConsole` read
    When the rule runs with --fix
    Then the import reads `import { routerLogConsole } from './metrics.ts'`

  @rule:migrate-services @T-1390 @router:test/delivery.test.ts:5
  Scenario: a multi-line import loses the service and keeps its layout
    Given the option serviceImports Delivery and a one-per-line import of Delivery, makeRequest and `type SendOutcome`
    And nothing names Delivery
    Then Delivery goes and the other two stay one per line

  @rule:migrate-services @T-1390
  Scenario: an import whose only specifier is an unused listed service goes with its line
    Given the option serviceImports Delivery and `import { Delivery } from './delivery.ts';` with no use
    Then the line is removed

  @rule:migrate-services @T-1390 @router:src/aws.ts:8
  Scenario: the only specifier, named only in types, becomes a top-level type import
    Given the option serviceImports SecretStore and `import { SecretStore } from './secrets.ts'` named only as a type
    Then the import reads `import type { SecretStore } from './secrets.ts'`

  @rule:migrate-services @T-1390 @router:src/aws.ts:9
  Scenario: a service beside inline type specifiers hoists the declaration
    Given the option serviceImports LifecycleTable and `import { LifecycleTable, type QueryPage } from './targets.ts'` named only in types
    Then the import reads `import type { LifecycleTable, QueryPage } from './targets.ts'`

  @rule:migrate-services @T-1310 @T-1390
  Scenario: a static use rewrite keeps the class as an inline type for one pass
    Given `import { Delivery, makeRequest } from './delivery.ts'` and `Delivery.alb`
    When the rule runs with --fix once
    Then the import reads `import { type Delivery, makeRequest, deliveryAlb }` and a second pass drops `type Delivery`
    (the use edit can lose to another rule's edit in the same pass; the next pass only rewrites a use whose class is still imported)

  @rule:migrate-services @T-1390
  Scenario: a name used only in a typeof query, a re-exported name, a namespace and a default import stay (exceptional)
    Given listed services read as `typeof RouterConfig`, re-exported with `export { Delivery }`, imported as `* as Cfg` or as a default
    Then there is no report

  @rule:migrate-services @T-1390
  Scenario: an inline type service that is still named in a type stays (exceptional)
    Given the option serviceImports RouterConfig and `import { type RouterConfig, text }` with `(c: RouterConfig) => text(c)`
    Then there is no report

  @rule:migrate-services @T-879 @T-1390
  Scenario: the R of an op type hoists an import whose other specifiers are inline types
    Given `import { Store, type Page } from './store.ts'` and `Op<Page, NotFound, Store>`
    Then the R reads `{ store: Store }` and the import reads `import type { Store, Page } from './store.ts'`

  @rule:migrate-gen @T-888 @T-1390
  Scenario: a generator that yields the service hoists an import whose other specifiers are inline types
    Given `import { Store, type Page } from './store.ts'` and `yield* Store` as the only value use
    Then the import reads `import type { Store, Page } from './store.ts'`

  @rule:migrate-gen @T-1390
  Scenario: two services of one declaration yielded by one generator are rewritten in one edit
    Given `import { Store, Cache } from './services.ts'` and a generator that yields both
    Then the import reads `import type { Store, Cache } from './services.ts'`

  @rule:migrate-gen @T-1390
  Scenario: a service still read as a value beside a yielded one keeps the inline form (exceptional)
    Given `import { Store, Cache } from './services.ts'`, both yielded, and `Cache.of` read elsewhere
    Then the import reads `import { type Store, Cache } from './services.ts'`

  @rule:migrate-resources @T-1314 @T-1390 @router:src/cli/aws-secrets.ts:9
  Scenario: a release that replaces the last orElse takes its import along
    Given `import { op, orElse } from '@better-effect/core'` with `op` used elsewhere and `orElse(removeDir(dir), () => undefined)` as the release
    When the rule runs with --fix
    Then the release reads `settle(shield(removeDir(dir)))` and the import reads `import { op } from '@better-effect/core'`

  @rule:migrate-resources @T-1390
  Scenario: an orElse still used elsewhere, or an unused import the rewrite never touched, stays (exceptional)
    Given orElse also read after the resource, or an unused `settle` import with a plain release
    Then the import keeps those names

Unit tests are generated from this BDD description.
*/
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
