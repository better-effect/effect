import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { hintRuleOptions } from '../src/codemod-rules.ts';
import type { FileHintOptions } from '../src/codemod-rules.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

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
  it(
    '[T-1310] a file that reads a static layer of an imported service class gets both hints',
    () => {
      const result = build({
        [DELIVERY]: DELIVERY_SRC,
        [CONFIG]: CONFIG_SRC,
        [HANDLER]: HANDLER_SRC,
      });
      expect(result.get(HANDLER)).toStrictEqual({
        'migrate-services': {
          staticLayerImports: ['Delivery.alb:Delivery'],
          serviceImports: ['Delivery', 'RouterConfig'],
        },
      });
      expect(result.has(DELIVERY)).toBe(false);
      expect(result.has(CONFIG)).toBe(false);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[T-1310] a renamed import gives the alias as the local name and the class name after the colon', () => {
    const result = build({
      [DELIVERY]: DELIVERY_SRC,
      [HANDLER]: [
        "import { Delivery as Post } from './delivery.ts';",
        'export const live = Post.alb;',
        '',
      ].join('\n'),
    });
    expect(result.get(HANDLER)).toStrictEqual({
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
    expect(result.get(HANDLER)).toStrictEqual({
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
    expect(result.get(HANDLER)).toStrictEqual({
      'migrate-services': { serviceImports: ['Clockwork'] },
    });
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
    expect(result.get(HANDLER)).toStrictEqual({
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
    expect(other.get(HANDLER)).toStrictEqual({
      'migrate-services': { serviceImports: ['Delivery'] },
    });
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
  it(
    '[T-1310] the codemod rewrites the importing file and the class file together',
    async () => {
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
      const result = await valueOfOp(
        runCodemod({ cwd: dir, files: ['src/delivery.ts', 'src/handler.ts'], plugin }, realPorts),
      );
      expect(result.errors).toStrictEqual([]);
      const delivery = await readFileText(dir, 'src/delivery.ts');
      expect(delivery).toContain('interface Delivery');
      expect(delivery).toContain('export const deliveryAlb');
      expect(delivery).not.toContain('static readonly alb');
      const handler = await readFileText(dir, 'src/handler.ts');
      expect(handler).toContain("import { deliveryAlb } from './delivery.ts';");
      expect(handler).toContain('{ ...deliveryAlb }');
      expect(handler).not.toContain('Delivery.alb');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

describe('codemod service import beside a generator rewrite', () => {
  it(
    '[T-1350] the constant import is added when another rule rewrote the import block in the same pass',
    async () => {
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
      const result = await valueOfOp(runCodemod({ cwd: dir, files, plugin }, realPorts));
      expect(result.errors).toStrictEqual([]);
      const handler = await readFileText(dir, 'src/handler.ts');
      expect(handler).toContain('= deliveryAlb');
      expect(handler).not.toContain('Delivery.alb');
      expect(handler).toMatch(/import \{[^}]*\bdeliveryAlb\b[^}]*\} from '\.\/delivery\.ts'/);
      const again = await valueOfOp(runCodemod({ cwd: dir, files, plugin }, realPorts));
      expect(again.errors).toStrictEqual([]);
      expect(await readFileText(dir, 'src/handler.ts')).toBe(handler);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
