/*
Feature: importer scan (per-file rule hints from the modules that import a file)
  As the migration CLI
  I want to read how other modules use the exports of a module before the per-file rules run
  So that a rule that sees only one file still knows whether a layer factory is passed as plain deps or a memo is read elsewhere

  Background:
    Given an in-memory project: a map of absolute posix paths to source text
    And the scan returns a map from the exporting module to its hints
    And a hint holds two sorted lists without duplicates: providedDepsExports and memoExports
    And a module without any hint is absent from the result

  @DL-T1000 @SP-T1000
  Scenario: an export called inside the deps argument of provide is a provided-deps export
    Given store.ts exports makeStoreLayer and app.ts calls provide(program, makeStoreLayer(fetchItem))
    When the importers are scanned
    Then store.ts has providedDepsExports ["makeStoreLayer"] and no memoExports

  @DL-T1000
  Scenario: the pipe form and the run argument count as providing too
    Given importers that call program.pipe(provide(makeStoreLayer(f))), run(program, makeStoreLayer(f)) and runPromise(provide(program, makeStoreLayer(f)))
    When the importers are scanned
    Then makeStoreLayer is a provided-deps export of its module

  @DL-T1000
  Scenario: a call result kept in a local constant and then provided counts
    Given test.ts has const okStore = makeStoreLayer(f) and later provide(program, okStore)
    When the importers are scanned
    Then makeStoreLayer is a provided-deps export of its module

  @DL-T1000
  Scenario: an export that is only called but never provided is not hinted
    Given an importer calls makeStoreLayer(f) and logs the result
    When the importers are scanned
    Then the module has no hint

  @DL-T1000
  Scenario: the factory itself (not called) passed as deps is not hinted
    Given an importer passes makeStoreLayer without calling it as the deps argument
    When the importers are scanned
    Then the module has no hint

  @DL-T1000
  Scenario: a cache export read with yield* in an importer is a memo export
    Given lookup.ts has export const makeItemCache = Cache.make({ ... }) and use.ts has const cache = yield* makeItemCache
    When the importers are scanned
    Then lookup.ts has memoExports ["makeItemCache"]

  @DL-T1000
  Scenario: a cache constructor variant also counts
    Given lookup.ts exports a result of Cache.makeWith (or of memo(...) in migrated code) and an importer reads it with yield* (or await use)
    When the importers are scanned
    Then the export is a memo export

  @DL-T1000
  Scenario: a cache export that is not read with yield* is not hinted
    Given an importer references makeItemCache without yield* (passed on, or only imported)
    When the importers are scanned
    Then the module has no hint

  @DL-T1000
  Scenario: an export that is read with yield* but is not a cache is not hinted
    Given lookup.ts exports a plain constant and an importer reads it with yield*
    When the importers are scanned
    Then the module has no hint

  @DL-T1000
  Scenario: both kinds in one module
    Given store.ts exports a layer factory used as provided deps and a cache read with yield* elsewhere
    When the importers are scanned
    Then the module has both lists filled

  @DL-T1000
  Scenario: several importers are merged, sorted and deduplicated
    Given three importers that use the same two exports in different order
    When the importers are scanned
    Then each list holds each name once in alphabetical order

  @DL-T1000
  Scenario: an import alias does not hide the export
    Given an importer writes import { makeStoreLayer as mk } and provides mk(f)
    When the importers are scanned
    Then the hint names makeStoreLayer, the exported name

  @DL-T1000
  Scenario: a namespace import is followed through member access
    Given an importer imports the module as a namespace and provides ns.makeStoreLayer(f)
    When the importers are scanned
    Then makeStoreLayer is a provided-deps export of its module

  @DL-T1000
  Scenario: a re-export chain attributes the hint to the defining module
    Given index.ts re-exports makeStoreLayer from store.ts and app.ts imports it from index.ts
    When the importers are scanned
    Then the hint is on store.ts and index.ts has none

  @DL-T1000
  Scenario: imports without extension and with a .js suffix resolve to the source file
    Given importers that write './store', './store.ts' and './store.js'
    When the importers are scanned
    Then all three count for store.ts

  @DL-T1000
  Scenario: a dynamic import is ignored
    Given an importer loads the module with await import('./store.ts') and provides the result's export
    When the importers are scanned
    Then the module has no hint

  @DL-T1000
  Scenario: package imports are ignored
    Given an importer provides makeStoreLayer imported from a bare package name
    When the importers are scanned
    Then the result is empty

  @DL-T1000
  Scenario: an importer that does not parse yields no hint and does not stop the scan
    Given one importer with a syntax error that mentions makeStoreLayer and another valid importer of a different export
    When the importers are scanned
    Then the valid importer's hint is present and nothing is thrown
    And the broken importer contributes nothing

  @DL-T1000
  Scenario: an empty project and a project without imports give an empty result
    Given no files, or files that import nothing
    When the importers are scanned
    Then the result has no entries

  @DL-T1000
  Scenario: the result does not depend on the order of the input
    Given the same files inserted in two different orders
    When the importers are scanned
    Then both results are equal, including the order of the entries

  @DL-T1000
  Scenario: the real sample case (already migrated form: memo construction, await use)
    Given store.ts with makeStoreLayer, lookup.ts with makeItemCache = memo(...), and test/sample.test.ts that passes makeStoreLayer(f) results as the run deps and reads makeItemCache with await use
    When the importers are scanned
    Then store.ts has providedDepsExports ["makeStoreLayer"] and lookup.ts has memoExports ["makeItemCache"]

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import type { RuleHints } from '@better-effect/lint';
import { scanImporters } from '../src/compose/importers.ts';

const STORE = '/p/src/store.ts';
const LOOKUP = '/p/src/lookup.ts';

const STORE_SRC = 'export const makeStoreLayer = (f: () => void) => ({ store: () => f });\n';
const LOOKUP_SRC = [
  "import { Cache } from 'effect';",
  'export const makeItemCache = Cache.make({ capacity: 16 });',
  '',
].join('\n');

function scan(files: Readonly<Record<string, string>>): ReadonlyMap<string, RuleHints> {
  return scanImporters(new Map(Object.entries(files)));
}

function hintsOf(
  result: ReadonlyMap<string, RuleHints>,
  file: string,
): { providedDepsExports: readonly string[]; memoExports: readonly string[] } | undefined {
  const hint = result.get(file);
  return hint === undefined
    ? undefined
    : { providedDepsExports: hint.providedDepsExports, memoExports: hint.memoExports };
}

const provided = (names: readonly string[]) => ({ providedDepsExports: names, memoExports: [] });
const memos = (names: readonly string[]) => ({ providedDepsExports: [], memoExports: names });

const importStore = "import { makeStoreLayer } from './store.ts';\n";

describe('scanImporters: provided deps', () => {
  it('[DL-T1000] an export called inside the deps argument of provide is a provided-deps export', () => {
    const result = scan({
      [STORE]: STORE_SRC,
      '/p/src/app.ts': `${importStore}export const run1 = provide(program, makeStoreLayer(fetchItem));\n`,
    });
    expect(hintsOf(result, STORE)).toEqual(provided(['makeStoreLayer']));
  });

  it('[DL-T1000] the pipe form counts as providing', () => {
    const result = scan({
      [STORE]: STORE_SRC,
      '/p/src/app.ts': `${importStore}export const a = program.pipe(provide(makeStoreLayer(f)));\n`,
    });
    expect(hintsOf(result, STORE)).toEqual(provided(['makeStoreLayer']));
  });

  it('[DL-T1000] the run argument counts as providing', () => {
    const result = scan({
      [STORE]: STORE_SRC,
      '/p/src/app.ts': `${importStore}export const a = run(program, makeStoreLayer(f));\n`,
    });
    expect(hintsOf(result, STORE)).toEqual(provided(['makeStoreLayer']));
  });

  it('[DL-T1000] runPromise around provide counts as providing', () => {
    const result = scan({
      [STORE]: STORE_SRC,
      '/p/src/app.ts': `${importStore}export const a = runPromise(provide(program, makeStoreLayer(f)));\n`,
    });
    expect(hintsOf(result, STORE)).toEqual(provided(['makeStoreLayer']));
  });

  it('[DL-T1000] a call result kept in a local constant and then provided counts', () => {
    const result = scan({
      [STORE]: STORE_SRC,
      '/p/test/t.ts': `${importStore.replace('./store', '../src/store')}const okStore = makeStoreLayer(f);\nexport const a = provide(program, okStore);\n`,
    });
    expect(hintsOf(result, STORE)).toEqual(provided(['makeStoreLayer']));
  });

  it('[DL-T1000] an export that is only called but never provided is not hinted', () => {
    const result = scan({
      [STORE]: STORE_SRC,
      '/p/src/app.ts': `${importStore}console.log(makeStoreLayer(f));\n`,
    });
    expect(result.has(STORE)).toBe(false);
  });

  it('[DL-T1000] the factory itself (not called) passed as deps is not hinted', () => {
    const result = scan({
      [STORE]: STORE_SRC,
      '/p/src/app.ts': `${importStore}export const a = provide(program, makeStoreLayer);\n`,
    });
    expect(result.has(STORE)).toBe(false);
  });
});

describe('scanImporters: memo exports', () => {
  it('[DL-T1000] a cache export read with yield* in an importer is a memo export', () => {
    const result = scan({
      [LOOKUP]: LOOKUP_SRC,
      '/p/src/use.ts': [
        "import { makeItemCache } from './lookup.ts';",
        'export const g = function* () { const cache = yield* makeItemCache; return cache; };',
        '',
      ].join('\n'),
    });
    expect(hintsOf(result, LOOKUP)).toEqual(memos(['makeItemCache']));
  });

  it('[DL-T1000] a cache constructor variant also counts', () => {
    const result = scan({
      [LOOKUP]:
        "import { Cache } from 'effect';\nexport const c = Cache.makeWith({ capacity: 2 });\n",
      '/p/src/use.ts':
        "import { c } from './lookup.ts';\nexport const g = function* () { return yield* c; };\n",
    });
    expect(hintsOf(result, LOOKUP)).toEqual(memos(['c']));
  });

  it('[DL-T1000] a cache export that is not read with yield* is not hinted', () => {
    const result = scan({
      [LOOKUP]: LOOKUP_SRC,
      '/p/src/use.ts':
        "import { makeItemCache } from './lookup.ts';\nexport const keep = [makeItemCache];\n",
    });
    expect(result.has(LOOKUP)).toBe(false);
  });

  it('[DL-T1000] an export read with yield* that is not a cache is not hinted', () => {
    const result = scan({
      [LOOKUP]: 'export const plain = 1;\n',
      '/p/src/use.ts':
        "import { plain } from './lookup.ts';\nexport const g = function* () { return yield* plain; };\n",
    });
    expect(result.has(LOOKUP)).toBe(false);
  });
});

describe('scanImporters: combining and resolving', () => {
  it('[DL-T1000] both kinds in one module', () => {
    const both = `${STORE_SRC}import { Cache } from 'effect';\nexport const mem = Cache.make({ capacity: 1 });\n`;
    const result = scan({
      [STORE]: both,
      '/p/src/app.ts': [
        "import { makeStoreLayer, mem } from './store.ts';",
        'export const a = provide(program, makeStoreLayer(f));',
        'export const g = function* () { return yield* mem; };',
        '',
      ].join('\n'),
    });
    expect(hintsOf(result, STORE)).toEqual({
      providedDepsExports: ['makeStoreLayer'],
      memoExports: ['mem'],
    });
  });

  it('[DL-T1000] several importers are merged, sorted and deduplicated', () => {
    const two =
      'export const zeta = (f: () => void) => ({}); export const alpha = (f: () => void) => ({});\n';
    const use = (names: string) =>
      `import { ${names} } from './store.ts';\n${names
        .split(', ')
        .map((n) => `export const v${n} = provide(p, ${n}(f));`)
        .join('\n')}\n`;
    const result = scan({
      [STORE]: two,
      '/p/src/a.ts': use('zeta, alpha'),
      '/p/src/b.ts': use('alpha, zeta'),
      '/p/src/c.ts': use('zeta'),
    });
    expect(hintsOf(result, STORE)).toEqual(provided(['alpha', 'zeta']));
  });

  it('[DL-T1000] an import alias does not hide the export', () => {
    const result = scan({
      [STORE]: STORE_SRC,
      '/p/src/app.ts':
        "import { makeStoreLayer as mk } from './store.ts';\nexport const a = provide(p, mk(f));\n",
    });
    expect(hintsOf(result, STORE)).toEqual(provided(['makeStoreLayer']));
  });

  it('[DL-T1000] a namespace import is followed through member access', () => {
    const result = scan({
      [STORE]: STORE_SRC,
      '/p/src/app.ts':
        "import * as ns from './store.ts';\nexport const a = provide(p, ns.makeStoreLayer(f));\n",
    });
    expect(hintsOf(result, STORE)).toEqual(provided(['makeStoreLayer']));
  });

  it('[DL-T1000] a re-export chain attributes the hint to the defining module', () => {
    const result = scan({
      [STORE]: STORE_SRC,
      '/p/src/index.ts': "export { makeStoreLayer } from './store.ts';\n",
      '/p/src/app.ts':
        "import { makeStoreLayer } from './index.ts';\nexport const a = provide(p, makeStoreLayer(f));\n",
    });
    expect(hintsOf(result, STORE)).toEqual(provided(['makeStoreLayer']));
    expect(result.has('/p/src/index.ts')).toBe(false);
  });

  it('[DL-T1000] imports without extension and with a .js suffix resolve to the source file', () => {
    for (const spec of ['./store', './store.ts', './store.js']) {
      const result = scan({
        [STORE]: STORE_SRC,
        '/p/src/app.ts': `import { makeStoreLayer } from '${spec}';\nexport const a = provide(p, makeStoreLayer(f));\n`,
      });
      expect(hintsOf(result, STORE)).toEqual(provided(['makeStoreLayer']));
    }
  });
});

describe('scanImporters: ignored and exceptional input', () => {
  it('[DL-T1000] a dynamic import is ignored', () => {
    const result = scan({
      [STORE]: STORE_SRC,
      '/p/src/app.ts': [
        'export const a = async () => {',
        "  const m = await import('./store.ts');",
        '  return provide(p, m.makeStoreLayer(f));',
        '};',
        '',
      ].join('\n'),
    });
    expect(result.has(STORE)).toBe(false);
  });

  it('[DL-T1000] package imports are ignored', () => {
    const result = scan({
      [STORE]: STORE_SRC,
      '/p/src/app.ts':
        "import { makeStoreLayer } from 'some-package';\nexport const a = provide(p, makeStoreLayer(f));\n",
    });
    expect(result.size).toBe(0);
  });

  it('[DL-T1000] an importer that does not parse yields no hint and does not stop the scan', () => {
    const files = {
      [STORE]: STORE_SRC,
      [LOOKUP]: LOOKUP_SRC,
      '/p/src/broken.ts':
        "import { makeStoreLayer } from './store.ts';\nexport const a = provide(p, makeStoreLayer(f;\n",
      '/p/src/ok.ts':
        "import { makeItemCache } from './lookup.ts';\nexport const g = function* () { return yield* makeItemCache; };\n",
    };
    expect(() => scan(files)).not.toThrow();
    const result = scan(files);
    expect(hintsOf(result, LOOKUP)).toEqual(memos(['makeItemCache']));
    expect(result.has(STORE)).toBe(false);
  });

  it('[DL-T1000] an empty project and a project without imports give an empty result', () => {
    expect(scan({}).size).toBe(0);
    expect(scan({ [STORE]: STORE_SRC, '/p/src/x.ts': 'export const x = 1;\n' }).size).toBe(0);
  });

  it('[DL-T1000] the result does not depend on the order of the input', () => {
    const entries: [string, string][] = [
      [STORE, STORE_SRC],
      [LOOKUP, LOOKUP_SRC],
      ['/p/src/a.ts', `${importStore}export const a = provide(p, makeStoreLayer(f));\n`],
      [
        '/p/src/b.ts',
        "import { makeItemCache } from './lookup.ts';\nexport const g = function* () { return yield* makeItemCache; };\n",
      ],
    ];
    const forward = scanImporters(new Map(entries));
    const backward = scanImporters(new Map([...entries].reverse()));
    expect([...forward.entries()]).toEqual([...backward.entries()]);
    expect(forward.size).toBe(2);
  });
});

describe('scanImporters: the real sample case', () => {
  it('[DL-T1000] store and lookup get their hints from the test file (migrated form)', () => {
    const result = scan({
      '/p/src/store.ts':
        "import { airlock, op } from '@better-effect/core';\nexport function makeStoreLayer(fetchItem: () => void): { store: () => unknown } {\n  return { store: () => fetchItem };\n}\n",
      '/p/src/lookup.ts':
        "import { memo } from '@better-effect/cache';\nexport const makeItemCache = memo((id: string) => id, { key: (id) => id });\n",
      '/p/test/sample.test.ts': [
        "import { makeItemCache } from '../src/lookup.ts';",
        "import { makeStoreLayer } from '../src/store.ts';",
        'const okStore = makeStoreLayer(() => undefined);',
        'const flaky = makeStoreLayer(async () => undefined);',
        'export const t1 = run(loadOrDefault("a"), flaky);',
        'export const t2 = run(program, okStore);',
        'export const program = op()(async ({ use }) => { const cache = await use(makeItemCache); return cache; });',
        '',
      ].join('\n'),
    });
    expect(hintsOf(result, '/p/src/store.ts')).toEqual(provided(['makeStoreLayer']));
    expect(hintsOf(result, '/p/src/lookup.ts')).toEqual(memos(['makeItemCache']));
  });
});
