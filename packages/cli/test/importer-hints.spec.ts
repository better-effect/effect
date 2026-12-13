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
    expect(hintsOf(result, STORE)).toStrictEqual(provided(['makeStoreLayer']));
  });

  it('[DL-T1000] the pipe form counts as providing', () => {
    const result = scan({
      [STORE]: STORE_SRC,
      '/p/src/app.ts': `${importStore}export const a = program.pipe(provide(makeStoreLayer(f)));\n`,
    });
    expect(hintsOf(result, STORE)).toStrictEqual(provided(['makeStoreLayer']));
  });

  it('[DL-T1000] the run argument counts as providing', () => {
    const result = scan({
      [STORE]: STORE_SRC,
      '/p/src/app.ts': `${importStore}export const a = run(program, makeStoreLayer(f));\n`,
    });
    expect(hintsOf(result, STORE)).toStrictEqual(provided(['makeStoreLayer']));
  });

  it('[DL-T1000] runPromise around provide counts as providing', () => {
    const result = scan({
      [STORE]: STORE_SRC,
      '/p/src/app.ts': `${importStore}export const a = runPromise(provide(program, makeStoreLayer(f)));\n`,
    });
    expect(hintsOf(result, STORE)).toStrictEqual(provided(['makeStoreLayer']));
  });

  it('[DL-T1000] a call result kept in a local constant and then provided counts', () => {
    const result = scan({
      [STORE]: STORE_SRC,
      '/p/test/t.ts': `${importStore.replace('./store', '../src/store')}const okStore = makeStoreLayer(f);\nexport const a = provide(program, okStore);\n`,
    });
    expect(hintsOf(result, STORE)).toStrictEqual(provided(['makeStoreLayer']));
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
    expect(hintsOf(result, LOOKUP)).toStrictEqual(memos(['makeItemCache']));
  });

  it('[DL-T1000] a cache constructor variant also counts', () => {
    const result = scan({
      [LOOKUP]:
        "import { Cache } from 'effect';\nexport const c = Cache.makeWith({ capacity: 2 });\n",
      '/p/src/use.ts':
        "import { c } from './lookup.ts';\nexport const g = function* () { return yield* c; };\n",
    });
    expect(hintsOf(result, LOOKUP)).toStrictEqual(memos(['c']));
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
    expect(hintsOf(result, STORE)).toStrictEqual({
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
    expect(hintsOf(result, STORE)).toStrictEqual(provided(['alpha', 'zeta']));
  });

  it('[DL-T1000] an import alias does not hide the export', () => {
    const result = scan({
      [STORE]: STORE_SRC,
      '/p/src/app.ts':
        "import { makeStoreLayer as mk } from './store.ts';\nexport const a = provide(p, mk(f));\n",
    });
    expect(hintsOf(result, STORE)).toStrictEqual(provided(['makeStoreLayer']));
  });

  it('[DL-T1000] a namespace import is followed through member access', () => {
    const result = scan({
      [STORE]: STORE_SRC,
      '/p/src/app.ts':
        "import * as ns from './store.ts';\nexport const a = provide(p, ns.makeStoreLayer(f));\n",
    });
    expect(hintsOf(result, STORE)).toStrictEqual(provided(['makeStoreLayer']));
  });

  it('[DL-T1000] a re-export chain attributes the hint to the defining module', () => {
    const result = scan({
      [STORE]: STORE_SRC,
      '/p/src/index.ts': "export { makeStoreLayer } from './store.ts';\n",
      '/p/src/app.ts':
        "import { makeStoreLayer } from './index.ts';\nexport const a = provide(p, makeStoreLayer(f));\n",
    });
    expect(hintsOf(result, STORE)).toStrictEqual(provided(['makeStoreLayer']));
    expect(result.has('/p/src/index.ts')).toBe(false);
  });

  it('[DL-T1000] imports without extension and with a .js suffix resolve to the source file', () => {
    for (const spec of ['./store', './store.ts', './store.js']) {
      const result = scan({
        [STORE]: STORE_SRC,
        '/p/src/app.ts': `import { makeStoreLayer } from '${spec}';\nexport const a = provide(p, makeStoreLayer(f));\n`,
      });
      expect(hintsOf(result, STORE)).toStrictEqual(provided(['makeStoreLayer']));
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
    expect(hintsOf(result, LOOKUP)).toStrictEqual(memos(['makeItemCache']));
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
    const backward = scanImporters(new Map([...entries].toReversed()));
    expect([...forward.entries()]).toStrictEqual([...backward.entries()]);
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
    expect(hintsOf(result, '/p/src/store.ts')).toStrictEqual(provided(['makeStoreLayer']));
    expect(hintsOf(result, '/p/src/lookup.ts')).toStrictEqual(memos(['makeItemCache']));
  });
});
