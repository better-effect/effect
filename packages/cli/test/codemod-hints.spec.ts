/*
Feature: codemod passes per-file cross-file hints as rule options (T-1189, T-1000 part 4)
  As the migration CLI
  I want each file to get the rule options that the importer scan derives for that file
  So that migrate-services, migrate-cache and migrate-gen, which see one file only, fix the file that needs the fix

  Background:
    Given an in-memory project: a map of absolute posix paths to source text
    And hintRuleOptions returns a map from a file to its options per rule name (without plugin prefix)
    And a file without any option is absent from the result

  @DL-T1000 @SP-T1000
  Scenario: a provided-deps export gives the exporting file a migrate-services option
    Given store.ts exports makeStoreLayer and app.ts provides makeStoreLayer(f) as deps
    When the hint options are built
    Then store.ts has migrate-services { providedDepsExports: ["makeStoreLayer"] } and app.ts has no option

  @DL-T1000 @SP-T1000
  Scenario: a memo read gives the reading file a migrate-cache option with its local name
    Given lookup.ts exports makeItemCache = Cache.make(...) and use.ts reads it with yield* makeItemCache
    When the hint options are built
    Then use.ts has migrate-cache { memoExports: ["makeItemCache"] } and migrate-gen with the same list (T-1261)
    And lookup.ts, the exporting file, has no migrate-cache and no migrate-gen option

  @DL-T1000
  Scenario: a renamed import gives the local name, not the exported one
    Given use.ts writes import { makeItemCache as items } and reads yield* items
    When the hint options are built
    Then use.ts has migrate-cache { memoExports: ["items"] } and migrate-gen with the same list (T-1261)

  @DL-T1000
  Scenario: the migrated read through use counts too
    Given lookup.ts exports makeItemCache = memo(...) and use.ts reads await use(makeItemCache)
    When the hint options are built
    Then use.ts has migrate-cache { memoExports: ["makeItemCache"] } and migrate-gen with the same list (T-1261)

  @DL-T1000
  Scenario: a read through a namespace member gives no migrate-cache option
    Given use.ts imports lookup.ts as a namespace and reads yield* ns.makeItemCache
    When the hint options are built
    Then use.ts has no option, because the rule matches a bare local name only

  @DL-T1000
  Scenario: a cache that is imported but not read, or a read of a non-cache, gives no option
    Given use.ts imports makeItemCache and only passes it on, and reads yield* of a plain exported constant
    When the hint options are built
    Then the result is empty

  @DL-T1000
  Scenario: one file can get both options, and lists are sorted without duplicates
    Given store.ts exports a provided layer factory and also reads two imported caches, one of them twice
    When the hint options are built
    Then store.ts has migrate-services, migrate-cache and migrate-gen options, each list sorted and without duplicates

  @DL-T1000
  Scenario: an empty project, a project without imports and an unparsable file give no option and nothing is thrown
    Given no files, files that import nothing, or an importer with a syntax error
    When the hint options are built
    Then the result is empty and nothing is thrown

  @DL-T1000
  Scenario: the result does not depend on the order of the input
    Given the same files inserted in two different orders
    When the hint options are built
    Then both results are equal, including the order of the entries

  @DL-T1000 @SP-T1000
  Scenario: the codemod hands the provided-deps hint to the exporting file
    Given a real project where store.ts returns Layer.succeed(Store)(...) from makeStoreLayer and app.ts provides makeStoreLayer(f)
    When the codemod runs over both files
    Then store.ts declares makeStoreLayer as returning the plain deps value { store: Store } and holds no thunk

  @DL-T1000
  Scenario: the hints come from every file even when --only limits rewriting
    Given the same project and --only matching store.ts only
    When the codemod runs
    Then store.ts gets the plain deps value and app.ts is not rewritten

  @DL-T1000
  Scenario: without an importer that provides it the factory keeps the thunk
    Given store.ts alone, with nothing that provides makeStoreLayer
    When the codemod runs
    Then store.ts keeps the factory thunk { store: () => Store }

  @DL-T1000
  Scenario: a missing file in the list does not stop the hints for the other files
    Given the project plus a listed file that does not exist
    When the codemod runs
    Then the missing file is a codemod error and store.ts still gets the plain deps value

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
  it('[DL-T1000] a provided-deps export gives the exporting file a migrate-services option', () => {
    const result = build({
      [STORE]: STORE_SRC,
      [APP]:
        "import { makeStoreLayer } from './store.ts';\nexport const r = provide(program, makeStoreLayer(f));\n",
    });
    expect(result.get(STORE)).toEqual({
      'migrate-services': { providedDepsExports: ['makeStoreLayer'] },
    });
    expect(result.has(APP)).toBe(false);
  });

  it('[DL-T1000] a memo read gives the reading file a migrate-cache option with its local name', () => {
    const result = build({
      [LOOKUP]: LOOKUP_SRC,
      [USE]:
        "import { makeItemCache } from './lookup.ts';\n" +
        gen('  const cache = yield* makeItemCache;'),
    });
    expect(result.get(USE)).toEqual({
      'migrate-cache': { memoExports: ['makeItemCache'] },
      'migrate-gen': { memoExports: ['makeItemCache'] },
    });
    expect(result.get(LOOKUP)?.['migrate-cache']).toBeUndefined();
    expect(result.get(LOOKUP)?.['migrate-gen']).toBeUndefined();
  });

  it('[DL-T1000] a renamed import gives the local name, not the exported one', () => {
    const result = build({
      [LOOKUP]: LOOKUP_SRC,
      [USE]:
        "import { makeItemCache as items } from './lookup.ts';\n" +
        gen('  const cache = yield* items;'),
    });
    expect(result.get(USE)).toEqual({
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
    expect(result.get(USE)).toEqual({
      'migrate-cache': { memoExports: ['makeItemCache'] },
      'migrate-gen': { memoExports: ['makeItemCache'] },
    });
  });

  it('[DL-T1000] a read through a namespace member gives no migrate-cache option', () => {
    const result = build({
      [LOOKUP]: LOOKUP_SRC,
      [USE]:
        "import * as ns from './lookup.ts';\n" + gen('  const cache = yield* ns.makeItemCache;'),
    });
    expect(result.has(USE)).toBe(false);
    expect(result.size).toBe(0);
  });

  it('[DL-T1000] a cache that is imported but not read, or a read of a non-cache, gives no option', () => {
    const result = build({
      [LOOKUP]: LOOKUP_SRC,
      [USE]:
        "import { makeItemCache, plain } from './lookup.ts';\nexport const passed = keep(makeItemCache);\n" +
        gen('  const n = yield* plain;'),
    });
    expect(result.size).toBe(0);
  });

  it('[DL-T1000] one file can get both options, and lists are sorted without duplicates', () => {
    const result = build({
      [LOOKUP]: LOOKUP_SRC,
      [STORE]:
        "import { otherCache, makeItemCache } from './lookup.ts';\nexport const makeStoreLayer = (f: () => void) => ({ store: () => f });\n" +
        gen(
          '  const b = yield* otherCache;\n  const a = yield* makeItemCache;\n  const c = yield* otherCache;',
        ),
      [APP]:
        "import { makeStoreLayer } from './store.ts';\nexport const r = run(program, makeStoreLayer(f));\n",
    });
    expect(result.get(STORE)).toEqual({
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

  it('[DL-T1000] the result does not depend on the order of the input', () => {
    const entries: [string, string][] = [
      [LOOKUP, LOOKUP_SRC],
      [STORE, STORE_SRC],
      [
        USE,
        "import { makeItemCache } from './lookup.ts';\n" +
          gen('  const cache = yield* makeItemCache;'),
      ],
      [
        APP,
        "import { makeStoreLayer } from './store.ts';\nexport const r = provide(program, makeStoreLayer(f));\n",
      ],
    ];
    const forward = hintRuleOptions(new Map(entries));
    const backward = hintRuleOptions(new Map([...entries].reverse()));
    expect([...forward.entries()]).toEqual([...backward.entries()]);
    expect([...forward.keys()]).toEqual([STORE, USE]);
  });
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
  it('[DL-T1000] the codemod hands the provided-deps hint to the exporting file', async () => {
    const dir = await makeProject({ 'src/store.ts': REAL_STORE, 'src/app.ts': REAL_APP });
    const plugin = await loadRealPlugin();
    const result = await runCodemod(
      { cwd: dir, files: ['src/store.ts', 'src/app.ts'], plugin },
      realPorts,
    );
    const store = await readFileText(dir, 'src/store.ts');
    expect(store).toContain(PLAIN_SIGNATURE);
    expect(store).not.toContain('store: () =>');
    expect(result.errors).toEqual([]);
  });

  it('[DL-T1000] the hints come from every file even when --only limits rewriting', async () => {
    const dir = await makeProject({ 'src/store.ts': REAL_STORE, 'src/app.ts': REAL_APP });
    const plugin = await loadRealPlugin();
    const result = await runCodemod(
      { cwd: dir, files: ['src/store.ts', 'src/app.ts'], only: 'src/store.ts', plugin },
      realPorts,
    );
    expect(await readFileText(dir, 'src/store.ts')).toContain(PLAIN_SIGNATURE);
    expect(await readFileText(dir, 'src/app.ts')).toBe(REAL_APP);
    expect(result.changedFiles).toEqual(['src/store.ts']);
  });

  it('[DL-T1000] without an importer that provides it the factory keeps the thunk', async () => {
    const dir = await makeProject({ 'src/store.ts': REAL_STORE });
    const plugin = await loadRealPlugin();
    await runCodemod({ cwd: dir, files: ['src/store.ts'], plugin }, realPorts);
    expect(await readFileText(dir, 'src/store.ts')).toContain('{ store: () => Store }');
  });

  it('[DL-T1000] a missing file in the list does not stop the hints for the other files', async () => {
    const dir = await makeProject({ 'src/store.ts': REAL_STORE, 'src/app.ts': REAL_APP });
    const plugin = await loadRealPlugin();
    const result = await runCodemod(
      { cwd: dir, files: ['src/store.ts', 'src/app.ts', 'src/gone.ts'], plugin },
      realPorts,
    );
    expect(result.errors.map((error) => error.file)).toEqual(['src/gone.ts']);
    expect(await readFileText(dir, 'src/store.ts')).toContain(PLAIN_SIGNATURE);
  });
});
