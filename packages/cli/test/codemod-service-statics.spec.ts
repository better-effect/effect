/*
Feature: codemod tells a file that imports a service class how to read its static layers and its type-only imports (T-1310, router upgrade T-852)
  As the migration CLI
  I want each file that imports a service class (a class that extends Context.Service, Context.Tag or Context.Reference) to know which static layers it reads
  So that migrate-services rewrites `Delivery.alb` to the exported constant `deliveryAlb` in the importing file and makes the class import a type import

  Background:
    Given an in-memory project: a map of absolute posix paths to source text
    And delivery.ts exports the service class Delivery with the static layer alb (an initialiser `Layer.sync(this, ...)`)
    And config.ts exports the service class RouterConfig with an empty body
    And hintRuleOptions returns a map from a file to its options per rule name (without plugin prefix)

  @T-1310
  Scenario: a file that reads a static layer of an imported service class gets both hints
    Given handler.ts imports Delivery and RouterConfig and reads Delivery.alb
    When the hint options are built
    Then handler.ts has migrate-services { staticLayerImports: ["Delivery.alb:Delivery"], serviceImports: ["Delivery", "RouterConfig"] }
    And delivery.ts and config.ts have no option

  @T-1310
  Scenario: a renamed import gives the alias as the local name and the class name after the colon
    Given handler.ts writes import { Delivery as Post } and reads Post.alb
    When the hint options are built
    Then handler.ts has migrate-services { staticLayerImports: ["Post.alb:Delivery"], serviceImports: ["Post"] }

  @T-1310
  Scenario: a class that is re-exported by an index module is found through it
    Given index.ts writes export { Delivery } from './delivery.ts' and handler.ts imports Delivery from './index.ts'
    When the hint options are built
    Then handler.ts has migrate-services { staticLayerImports: ["Delivery.alb:Delivery"], serviceImports: ["Delivery"] }

  @T-1310
  Scenario: a class with a member that is not a static layer lists no static
    Given Clockwork has the static member zero = 0 and handler.ts reads Clockwork.zero
    When the hint options are built
    Then handler.ts has migrate-services { serviceImports: ["Clockwork"] } and no staticLayerImports

  @T-1310
  Scenario: an older Context.Tag class and a Context.Reference class count as service classes
    Given db.ts exports a class that extends Context.Tag('Db')<Db, Shape>() and level.ts one that extends Context.Reference
    When handler.ts imports both
    Then handler.ts has serviceImports with both local names

  @T-1310
  Scenario: nothing is hinted for a type import, a function import, a non-relative import, a namespace import or an unlisted member
    Given handler.ts writes import type { Delivery }, import { makeRequest }, import { Layer } from 'effect', import * as D and reads Delivery.other
    When the hint options are built
    Then handler.ts has no migrate-services option for them, and a service import still lists no static for the member that is not a static layer

  @T-1310
  Scenario: an unparsable importer gives no hint and nothing is thrown (exceptional)
    Given handler.ts has a syntax error
    When the hint options are built
    Then handler.ts has no option and nothing is thrown

  @T-1310 @e2e:router/src/handler.ts:151
  Scenario: the codemod rewrites the importing file and the class file together
    Given a real project with delivery.ts (Delivery with the static layer alb) and handler.ts that merges Delivery.alb with Layer.mergeAll
    When the codemod runs over both files
    Then delivery.ts holds the interface Delivery and the exported constant deliveryAlb
    And handler.ts imports deliveryAlb only (nothing names Delivery any more, so no `type Delivery` is left, T-1390), reads deliveryAlb and no longer mentions Delivery.alb

  @T-1350 @e2e:router/src/handler.ts:167
  Scenario: the constant import is added when another rule rewrote the import block in the same pass
    Given handler.ts has an Effect.gen that reads yield* RouterConfig and a default parameter Delivery.alb, after the import of Delivery
    When the codemod runs over delivery.ts, config.ts and handler.ts
    Then handler.ts reads deliveryAlb and no longer mentions Delivery.alb
    And the import from delivery.ts lists deliveryAlb
    And a second run changes nothing

Unit tests are generated from this BDD description.
*/
import { afterAll, describe, expect, it } from '@rstest/core';
import { hintRuleOptions, runCodemod } from '../src/codemod.ts';
import type { FileHintOptions } from '../src/codemod.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const DELIVERY = '/p/src/delivery.ts';
const CONFIG = '/p/src/config.ts';
const HANDLER = '/p/src/handler.ts';
const INDEX = '/p/src/index.ts';

const DELIVERY_SRC = [
  "import { Context, Layer } from 'effect';",
  '',
  'export class Delivery extends Context.Service<',
  '  Delivery,',
  '  { readonly send: (n: number) => number }',
  ">()('sample/Delivery') {",
  '  static readonly alb = Layer.sync(this, () => ({ send: (n: number) => n }));',
  '}',
  '',
  'export const makeRequest = (n: number): number => n;',
  '',
].join('\n');

const CONFIG_SRC = [
  "import { Context } from 'effect';",
  '',
  "export class RouterConfig extends Context.Service<RouterConfig, { readonly port: number }>()('sample/RouterConfig') {}",
  '',
].join('\n');

const HANDLER_SRC = [
  "import { RouterConfig } from './config.ts';",
  "import { Delivery } from './delivery.ts';",
  '',
  'export const live = Delivery.alb;',
  'export const read = (c: RouterConfig) => c;',
  '',
].join('\n');

function build(files: Readonly<Record<string, string>>): ReadonlyMap<string, FileHintOptions> {
  return hintRuleOptions(new Map(Object.entries(files)));
}

describe('hintRuleOptions service imports', () => {
  it('[T-1310] a file that reads a static layer of an imported service class gets both hints', () => {
    const result = build({
      [DELIVERY]: DELIVERY_SRC,
      [CONFIG]: CONFIG_SRC,
      [HANDLER]: HANDLER_SRC,
    });
    expect(result.get(HANDLER)).toEqual({
      'migrate-services': {
        staticLayerImports: ['Delivery.alb:Delivery'],
        serviceImports: ['Delivery', 'RouterConfig'],
      },
    });
    expect(result.has(DELIVERY)).toBe(false);
    expect(result.has(CONFIG)).toBe(false);
  });

  it('[T-1310] a renamed import gives the alias as the local name and the class name after the colon', () => {
    const result = build({
      [DELIVERY]: DELIVERY_SRC,
      [HANDLER]: [
        "import { Delivery as Post } from './delivery.ts';",
        'export const live = Post.alb;',
        '',
      ].join('\n'),
    });
    expect(result.get(HANDLER)).toEqual({
      'migrate-services': { staticLayerImports: ['Post.alb:Delivery'], serviceImports: ['Post'] },
    });
  });

  it('[T-1310] a class that is re-exported by an index module is found through it', () => {
    const result = build({
      [DELIVERY]: DELIVERY_SRC,
      [INDEX]: "export { Delivery } from './delivery.ts';\n",
      [HANDLER]: [
        "import { Delivery } from './index.ts';",
        'export const live = Delivery.alb;',
        '',
      ].join('\n'),
    });
    expect(result.get(HANDLER)).toEqual({
      'migrate-services': {
        staticLayerImports: ['Delivery.alb:Delivery'],
        serviceImports: ['Delivery'],
      },
    });
  });

  it('[T-1310] a class with a member that is not a static layer lists no static', () => {
    const result = build({
      '/p/src/clock.ts': [
        "import { Context } from 'effect';",
        "export class Clockwork extends Context.Service<Clockwork, { readonly now: () => number }>()('k') {",
        '  static readonly zero = 0;',
        '}',
        '',
      ].join('\n'),
      [HANDLER]: [
        "import { Clockwork } from './clock.ts';",
        'export const z = Clockwork.zero;',
        '',
      ].join('\n'),
    });
    expect(result.get(HANDLER)).toEqual({ 'migrate-services': { serviceImports: ['Clockwork'] } });
  });

  it('[T-1310] an older Context.Tag class and a Context.Reference class count as service classes', () => {
    const result = build({
      '/p/src/db.ts':
        "import { Context } from 'effect';\nexport class Db extends Context.Tag('Db')<Db, { readonly q: () => number }>() {}\n",
      '/p/src/level.ts':
        "import { Context } from 'effect';\nexport class Level extends Context.Reference<Level, number>()('Level', { defaultValue: () => 1 }) {}\n",
      [HANDLER]:
        "import { Db } from './db.ts';\nimport { Level } from './level.ts';\nexport const both = (d: Db, l: Level) => [d, l];\n",
    });
    expect(result.get(HANDLER)).toEqual({
      'migrate-services': { serviceImports: ['Db', 'Level'] },
    });
  });

  it('[T-1310] nothing is hinted for a type import, a function import, a non-relative import, a namespace import or an unlisted member', () => {
    const result = build({
      [DELIVERY]: DELIVERY_SRC,
      [HANDLER]: [
        "import type { Delivery } from './delivery.ts';",
        "import { makeRequest } from './delivery.ts';",
        "import { Layer } from 'effect';",
        "import * as D from './delivery.ts';",
        'export const a = [makeRequest, Layer, D.Delivery.alb];',
        '',
      ].join('\n'),
    });
    expect(result.has(HANDLER)).toBe(false);
    const other = build({
      [DELIVERY]: DELIVERY_SRC,
      [HANDLER]: [
        "import { Delivery } from './delivery.ts';",
        'export const o = Delivery.other;',
        '',
      ].join('\n'),
    });
    expect(other.get(HANDLER)).toEqual({ 'migrate-services': { serviceImports: ['Delivery'] } });
  });

  it('[T-1310] an unparsable importer gives no hint and nothing is thrown', () => {
    const files = {
      [DELIVERY]: DELIVERY_SRC,
      [HANDLER]: `${HANDLER_SRC}export const broken = (;\n`,
    };
    expect(() => build(files)).not.toThrow();
    expect(build(files).has(HANDLER)).toBe(false);
  });
});

describe('codemod with service imports', () => {
  it('[T-1310] the codemod rewrites the importing file and the class file together', async () => {
    const dir = await makeProject({
      'src/delivery.ts': DELIVERY_SRC,
      'src/handler.ts': [
        "import { Layer } from 'effect';",
        "import { Delivery } from './delivery.ts';",
        '',
        'export const routerLayer = Layer.mergeAll(Delivery.alb);',
        '',
      ].join('\n'),
    });
    const plugin = await loadRealPlugin();
    const result = await runCodemod(
      { cwd: dir, files: ['src/delivery.ts', 'src/handler.ts'], plugin },
      realPorts,
    );
    expect(result.errors).toEqual([]);
    const delivery = await readFileText(dir, 'src/delivery.ts');
    expect(delivery).toContain('interface Delivery');
    expect(delivery).toContain('export const deliveryAlb');
    expect(delivery).not.toContain('static readonly alb');
    const handler = await readFileText(dir, 'src/handler.ts');
    expect(handler).toContain("import { deliveryAlb } from './delivery.ts';");
    expect(handler).toContain('{ ...deliveryAlb }');
    expect(handler).not.toContain('Delivery.alb');
  });
});

describe('codemod service import beside a generator rewrite', () => {
  it('[T-1350] the constant import is added when another rule rewrote the import block in the same pass', async () => {
    const dir = await makeProject({
      'src/delivery.ts': DELIVERY_SRC,
      'src/config.ts': CONFIG_SRC,
      'src/handler.ts': [
        "import { Effect, Layer } from 'effect';",
        "import { RouterConfig } from './config.ts';",
        "import { Delivery, makeRequest } from './delivery.ts';",
        '',
        'export const load = Effect.gen(function* () {',
        '  const config = yield* RouterConfig;',
        '  return config.port + makeRequest(1);',
        '});',
        '',
        'export function routerLayer(',
        '  delivery: Layer.Layer<Delivery, never, RouterConfig> = Delivery.alb,',
        '): Layer.Layer<Delivery, never, RouterConfig> {',
        '  return delivery;',
        '}',
        '',
      ].join('\n'),
    });
    const plugin = await loadRealPlugin();
    const files = ['src/delivery.ts', 'src/config.ts', 'src/handler.ts'];
    const result = await runCodemod({ cwd: dir, files, plugin }, realPorts);
    expect(result.errors).toEqual([]);
    const handler = await readFileText(dir, 'src/handler.ts');
    expect(handler).toContain('= deliveryAlb');
    expect(handler).not.toContain('Delivery.alb');
    expect(handler).toMatch(/import \{[^}]*\bdeliveryAlb\b[^}]*\} from '\.\/delivery\.ts'/);
    const again = await runCodemod({ cwd: dir, files, plugin }, realPorts);
    expect(again.errors).toEqual([]);
    expect(await readFileText(dir, 'src/handler.ts')).toBe(handler);
  });
});
