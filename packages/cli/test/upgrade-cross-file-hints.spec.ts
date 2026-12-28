import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import type { ExitCode } from '../src/exit-codes.ts';
import { upgrade } from '../src/upgrade.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { BASE } from './support/upgrade-fakes.ts';

afterAll(cleanupProjects);

const CROSS_STORE = [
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

const CROSS_LOOKUP = [
  "import { Cache, Effect } from 'effect';",
  '',
  'export const makeItemCache = Cache.makeWith((id: string) => Effect.succeed(id.length), {',
  '  capacity: 16,',
  "  timeToLive: '1 minute',",
  '});',
  '',
].join('\n');

async function upgradeReal(
  files: Readonly<Record<string, string>>,
): Promise<{ code: ExitCode; dir: string }> {
  const dir = await makeProject({
    'package.json': JSON.stringify({
      name: 'sample',
      type: 'module',
      engines: { node: '>=20' },
      dependencies: { effect: '3.0.0' },
    }),
    'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    ...files,
  });
  await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
  const plugin = await loadRealPlugin();
  const ports = {
    ...realPorts,
    git: {
      isClean: async () => Promise.resolve(true),
      headSha: async () => Promise.resolve('abc1234'),
    },
  };
  const code = await valueOfOp(
    upgrade(
      {
        ...BASE,
        cwd: dir,
        install: false,
        stages: {
          codemod: async (options, p) => valueOfOp(runCodemod({ ...options, plugin }, p)),
        },
      },
      ports,
    ),
  );
  return { code, dir };
}

const CROSS_PROVIDER = [
  "import { Effect } from 'effect';",
  "import { Store, makeStoreLayer } from './store.ts';",
  '',
  'const okStore = makeStoreLayer((id) => id.toUpperCase());',
  '',
  'export const loadOne = () =>',
  '  Effect.runPromise(',
  '    Effect.provide(',
  '      Effect.gen(function* () {',
  '        const store = yield* Store;',
  "        return yield* store.load('a');",
  '      }),',
  '      okStore,',
  '    ),',
  '  );',
  '',
].join('\n');

const CROSS_READER = [
  "import { Effect } from 'effect';",
  "import { makeItemCache as itemCache } from './lookup.ts';",
  '',
  'export const sizeOf = () =>',
  '  Effect.runPromise(',
  '    Effect.gen(function* () {',
  '      const cache = yield* itemCache;',
  "      return yield* cache('abc');",
  '    }),',
  '  );',
  '',
].join('\n');

const CROSS_GET_READER = [
  "import { Cache, Effect } from 'effect';",
  "import { makeItemCache as itemCache } from './lookup.ts';",
  '',
  'export const sizeOf = () =>',
  '  Effect.runPromise(',
  '    Effect.gen(function* () {',
  '      const cache = yield* itemCache;',
  "      return yield* Cache.get(cache, 'abc');",
  '    }),',
  '  );',
  '',
].join('\n');

describe('[upgrade cross-file hints] (T-1189)', () => {
  it(
    '[DL-T1000] a layer factory provided from another module migrates to type-checking code',
    async () => {
      const { code, dir } = await upgradeReal({
        'src/store.ts': CROSS_STORE,
        'src/consumer.ts': CROSS_PROVIDER,
      });
      const store = await readFileText(dir, 'src/store.ts');
      expect(store).toContain(
        'makeStoreLayer(fetchItem: (id: string) => string): { store: Store }',
      );
      expect(store).not.toContain('store: () =>');
      expect(await readFileText(dir, 'src/consumer.ts')).toContain('okStore)');
      expect(code).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-T1000] a memo exported by one module and read in another is read as the memoised function',
    async () => {
      const { code, dir } = await upgradeReal({
        'src/lookup.ts': CROSS_LOOKUP,
        'src/consumer.ts': CROSS_READER,
      });
      const consumer = await readFileText(dir, 'src/consumer.ts');
      expect(consumer).toContain('const cache = itemCache;');
      expect(consumer).not.toContain('use(itemCache)');
      expect(consumer).not.toContain('Deps<typeof itemCache>');
      expect(consumer).not.toContain('typeof cache');
      expect(await readFileText(dir, 'src/lookup.ts')).toContain(
        'export const makeItemCache = memo(',
      );
      expect(code).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-T1000] a Cache.get on a memo local read in another module types the op from the memo (T-1275)',
    async () => {
      const { code, dir } = await upgradeReal({
        'src/lookup.ts': CROSS_LOOKUP,
        'src/consumer.ts': CROSS_GET_READER,
      });
      const consumer = await readFileText(dir, 'src/consumer.ts');
      expect(consumer).toContain('const cache = itemCache;');
      expect(consumer).toContain(
        "op<{ errors: ErrorOf<ReturnType<typeof itemCache>>; deps: Deps<ReturnType<typeof itemCache>> }>('",
      );
      expect(consumer).toContain("use(cache('abc'))");
      expect(consumer).not.toContain('Cache.get');
      expect(code).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-T1000] without any importer that provides the factory the thunk stays',
    async () => {
      const { dir } = await upgradeReal({ 'src/store.ts': CROSS_STORE });
      expect(await readFileText(dir, 'src/store.ts')).toContain('{ store: () => Store }');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
