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

const STORE = '/p/src/store.ts';
const LOOKUP = '/p/src/lookup.ts';
const USE = '/p/src/use.ts';
const APP = '/p/src/app.ts';

const STORE_SRC = 'export const makeStoreLayer = (f: () => void) => ({ store: () => f });\n';
const LOOKUP_SRC = [
  "import { Cache } from 'effect';",
  'export const makeItemCache = Cache.make({ capacity: 16 });',
  'export const otherCache = Cache.makeWith((id: string) => id, { capacity: 4 });',
  'export const plain = 1;',
  '',
].join('\n');

function build(files: Readonly<Record<string, string>>): ReadonlyMap<string, FileHintOptions> {
  return hintRuleOptions(new Map(Object.entries(files)));
}

const gen = (body: string): string =>
  `export const program = Effect.gen(function* () {\n${body}\n});\n`;

describe('hintRuleOptions', () => {
  it(
    '[DL-T1000] a provided-deps export gives the exporting file a migrate-services option',
    () => {
      const result = build({
        [STORE]: STORE_SRC,
        [APP]:
          "import { makeStoreLayer } from './store.ts';\nexport const r = provide(program, makeStoreLayer(f));\n",
      });
      expect(result.get(STORE)).toStrictEqual({
        'migrate-services': { providedDepsExports: ['makeStoreLayer'] },
      });
      expect(result.has(APP)).toBe(false);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[DL-T1000] a memo read gives the reading file a migrate-cache option with its local name', () => {
    const result = build({
      [LOOKUP]: LOOKUP_SRC,
      [USE]: `import { makeItemCache } from './lookup.ts';\n${gen(
        '  const cache = yield* makeItemCache;',
      )}`,
    });
    expect(result.get(USE)).toStrictEqual({
      'migrate-cache': { memoExports: ['makeItemCache'] },
      'migrate-gen': { memoExports: ['makeItemCache'] },
    });
    expect(result.get(LOOKUP)?.['migrate-cache']).toBeUndefined();
    expect(result.get(LOOKUP)?.['migrate-gen']).toBeUndefined();
  });

  it('[DL-T1000] a renamed import gives the local name, not the exported one', () => {
    const result = build({
      [LOOKUP]: LOOKUP_SRC,
      [USE]: `import { makeItemCache as items } from './lookup.ts';\n${gen(
        '  const cache = yield* items;',
      )}`,
    });
    expect(result.get(USE)).toStrictEqual({
      'migrate-cache': { memoExports: ['items'] },
      'migrate-gen': { memoExports: ['items'] },
    });
  });

  it('[DL-T1000] the migrated read through use counts too', () => {
    const result = build({
      [LOOKUP]:
        "import { memo } from '@better-effect/cache';\nexport const makeItemCache = memo((id: string) => id, { key: (id) => id });\n",
      [USE]:
        "import { makeItemCache } from './lookup.ts';\nexport const program = op()(async ({ use }) => { const cache = await use(makeItemCache); return cache; });\n",
    });
    expect(result.get(USE)).toStrictEqual({
      'migrate-cache': { memoExports: ['makeItemCache'] },
      'migrate-gen': { memoExports: ['makeItemCache'] },
    });
  });

  it('[DL-T1000] a read through a namespace member gives no migrate-cache option', () => {
    const result = build({
      [LOOKUP]: LOOKUP_SRC,
      [USE]: `import * as ns from './lookup.ts';\n${gen('  const cache = yield* ns.makeItemCache;')}`,
    });
    expect(result.has(USE)).toBe(false);
    expect(result.size).toBe(0);
  });

  it('[DL-T1000] a cache that is imported but not read, or a read of a non-cache, gives no option', () => {
    const result = build({
      [LOOKUP]: LOOKUP_SRC,
      [USE]: `import { makeItemCache, plain } from './lookup.ts';\nexport const passed = keep(makeItemCache);\n${gen(
        '  const n = yield* plain;',
      )}`,
    });
    expect(result.size).toBe(0);
  });

  it('[DL-T1000] one file can get both options, and lists are sorted without duplicates', () => {
    const result = build({
      [LOOKUP]: LOOKUP_SRC,
      [STORE]: `import { otherCache, makeItemCache } from './lookup.ts';\nexport const makeStoreLayer = (f: () => void) => ({ store: () => f });\n${gen(
        '  const b = yield* otherCache;\n  const a = yield* makeItemCache;\n  const c = yield* otherCache;',
      )}`,
      [APP]:
        "import { makeStoreLayer } from './store.ts';\nexport const r = run(program, makeStoreLayer(f));\n",
    });
    expect(result.get(STORE)).toStrictEqual({
      'migrate-services': { providedDepsExports: ['makeStoreLayer'] },
      'migrate-cache': { memoExports: ['makeItemCache', 'otherCache'] },
      'migrate-gen': { memoExports: ['makeItemCache', 'otherCache'] },
    });
  });

  it('[DL-T1000] an empty project, a project without imports and an unparsable file give no option and nothing is thrown', () => {
    expect(build({}).size).toBe(0);
    expect(build({ [STORE]: STORE_SRC, [APP]: 'export const x = 1;\n' }).size).toBe(0);
    expect(
      build({
        [LOOKUP]: LOOKUP_SRC,
        [USE]: "import { makeItemCache } from './lookup.ts';\nconst = yield* makeItemCache (;\n",
      }).size,
    ).toBe(0);
  });

  it(
    '[DL-T1000] the result does not depend on the order of the input',
    () => {
      const entries: [string, string][] = [
        [LOOKUP, LOOKUP_SRC],
        [STORE, STORE_SRC],
        [
          USE,
          `import { makeItemCache } from './lookup.ts';\n${gen(
            '  const cache = yield* makeItemCache;',
          )}`,
        ],
        [
          APP,
          "import { makeStoreLayer } from './store.ts';\nexport const r = provide(program, makeStoreLayer(f));\n",
        ],
      ];
      const forward = hintRuleOptions(new Map(entries));
      const backward = hintRuleOptions(new Map([...entries].toReversed()));
      expect([...forward.entries()]).toStrictEqual([...backward.entries()]);
      expect([...forward.keys()]).toStrictEqual([STORE, USE]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

const REAL_STORE = [
  "import { Context, Effect, Layer } from 'effect';",
  '',
  'export class Store extends Context.Service<',
  '  Store,',
  '  { readonly load: (id: string) => Effect.Effect<string> }',
  ">()('sample/Store') {}",
  '',
  'export function makeStoreLayer(fetchItem: (id: string) => string): Layer.Layer<Store> {',
  '  return Layer.succeed(Store)({ load: (id) => Effect.succeed(fetchItem(id)) });',
  '}',
  '',
].join('\n');

const REAL_APP = [
  "import { Effect } from 'effect';",
  "import { Store, makeStoreLayer } from './store.ts';",
  '',
  'export const loadOne = () =>',
  '  Effect.runPromise(',
  '    Effect.provide(',
  '      Effect.gen(function* () {',
  '        const store = yield* Store;',
  "        return yield* store.load('a');",
  '      }),',
  '      makeStoreLayer((id) => id),',
  '    ),',
  '  );',
  '',
].join('\n');

const PLAIN_SIGNATURE = 'makeStoreLayer(fetchItem: (id: string) => string): { store: Store }';

describe('codemod with cross-file hints', () => {
  it(
    '[DL-T1000] the codemod hands the provided-deps hint to the exporting file',
    async () => {
      const dir = await makeProject({ 'src/store.ts': REAL_STORE, 'src/app.ts': REAL_APP });
      const plugin = await loadRealPlugin();
      const result = await valueOfOp(
        runCodemod({ cwd: dir, files: ['src/store.ts', 'src/app.ts'], plugin }, realPorts),
      );
      const store = await readFileText(dir, 'src/store.ts');
      expect(store).toContain(PLAIN_SIGNATURE);
      expect(store).not.toContain('store: () =>');
      expect(result.errors).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-T1000] the hints come from every file even when --only limits rewriting',
    async () => {
      const dir = await makeProject({ 'src/store.ts': REAL_STORE, 'src/app.ts': REAL_APP });
      const plugin = await loadRealPlugin();
      const result = await valueOfOp(
        runCodemod(
          { cwd: dir, files: ['src/store.ts', 'src/app.ts'], only: 'src/store.ts', plugin },
          realPorts,
        ),
      );
      expect(await readFileText(dir, 'src/store.ts')).toContain(PLAIN_SIGNATURE);
      expect(await readFileText(dir, 'src/app.ts')).toBe(REAL_APP);
      expect(result.changedFiles).toStrictEqual(['src/store.ts']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-T1000] without an importer that provides it the factory keeps the thunk',
    async () => {
      const dir = await makeProject({ 'src/store.ts': REAL_STORE });
      const plugin = await loadRealPlugin();
      await valueOfOp(runCodemod({ cwd: dir, files: ['src/store.ts'], plugin }, realPorts));
      expect(await readFileText(dir, 'src/store.ts')).toContain('{ store: () => Store }');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-T1000] a missing file in the list does not stop the hints for the other files',
    async () => {
      const dir = await makeProject({ 'src/store.ts': REAL_STORE, 'src/app.ts': REAL_APP });
      const plugin = await loadRealPlugin();
      const result = await valueOfOp(
        runCodemod(
          { cwd: dir, files: ['src/store.ts', 'src/app.ts', 'src/gone.ts'], plugin },
          realPorts,
        ),
      );
      expect(result.errors.map((error) => error.file)).toStrictEqual(['src/gone.ts']);
      expect(await readFileText(dir, 'src/store.ts')).toContain(PLAIN_SIGNATURE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
