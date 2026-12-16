import { describe, expect, it } from '@rstest/core';
import { scanClockRuntimeFactories, scanFactoryMapImports } from '../src/compose/importers.ts';

const MAPS = [
  'const helper = (x: number) => x;',
  'export const direct = { a: () => 1, b: function () { return 2; }, c() { return 3; } };',
  'export const spread = { ...direct, d: () => 4 };',
  'export const alias = direct;',
  'const build = () => ({ e: () => 5 });',
  'export const called = build();',
  'export const factory = () => ({ f: () => 6 });',
  'export const parens = ({ g: () => 7 });',
  'const s1 = s2;',
  'const s2 = s3;',
  'const s3 = { h: () => 8 };',
  'export const shallow = s1;',
  'export const empty = {};',
  'export const notFn = { i: 1 };',
  'export const casted = { j: () => 9 } as const;',
  'export const blockFactory = () => { return { k: () => 10 }; };',
  'export const blockCall = blockFactory();',
  'export function declared() { return { l: () => 11 }; }',
  "import { external } from './external.ts';",
  'export const importedCall = external();',
  'const d1 = d2;',
  'const d2 = d3;',
  'const d3 = d4;',
  'const d4 = d5;',
  'const d5 = { m: () => 12 };',
  'export const deep = d1;',
  'export const used = helper(1);',
].join('\n');

const EXTERNAL = 'export const external = () => 13;';

const ACCEPTED = [
  "import { direct, spread, alias as aliased, called, factory, parens, shallow } from './maps.ts';",
  'export const all = [direct, spread, aliased, called, factory, parens, shallow];',
].join('\n');

const REFUSED = [
  "import { empty, notFn, casted, blockFactory, blockCall, declared, importedCall, deep, used } from './maps.ts';",
  'export const all = [empty, notFn, casted, blockFactory, blockCall, declared, importedCall, deep, used];',
].join('\n');

const mapsWith = (importers: Readonly<Record<string, string>>): ReadonlyMap<string, string> =>
  new Map([['/p/external.ts', EXTERNAL], ['/p/maps.ts', MAPS], ...Object.entries(importers)]);

describe('scanFactoryMapImports (characterization)', () => {
  it('[T-1365] lists object maps, spreads, aliases and calls of local arrows', () => {
    const found = scanFactoryMapImports(mapsWith({ '/p/use.ts': ACCEPTED }));
    expect([...found.entries()]).toStrictEqual([
      ['/p/use.ts', ['aliased', 'called', 'direct', 'factory', 'parens', 'shallow', 'spread']],
    ]);
  });

  it('[T-1365] refuses empty, non-function, cast, block-bodied, declared, imported and too deep shapes (invalid input)', () => {
    expect(scanFactoryMapImports(mapsWith({ '/p/use.ts': REFUSED })).size).toBe(0);
  });

  it('[T-1365] follows a re-export and keeps importers in path order', () => {
    const found = scanFactoryMapImports(
      mapsWith({
        '/p/z.ts': "import { renamed } from './index.ts';\nexport const z = renamed;",
        '/p/index.ts': "export { direct as renamed } from './maps.ts';",
        '/p/a.ts': "import { direct } from './maps.ts';\nexport const a = direct;",
      }),
    );
    expect([...found.entries()]).toStrictEqual([
      ['/p/a.ts', ['direct']],
      ['/p/z.ts', ['renamed']],
    ]);
  });

  it('[T-1365] ignores an unparsable file, a package import and an unknown name (exceptional)', () => {
    const found = scanFactoryMapImports(
      mapsWith({
        '/p/broken.ts': "import { direct } from './maps.ts';\nconst = ;",
        '/p/package.ts': "import { direct } from 'some-package';\nexport const p = direct;",
        '/p/unknown.ts': "import { missing } from './maps.ts';\nexport const u = missing;",
      }),
    );
    expect(found.size).toBe(0);
  });
});

const HANDLER = [
  "import { ManagedRuntime } from 'effect';",
  'export const makeRuntime = (layer: unknown) => ManagedRuntime.make(layer);',
  'export function overloaded(layer: string): unknown;',
  'export function overloaded(layer: unknown): unknown {',
  '  return ManagedRuntime.make(layer);',
  '}',
  'export const constant = (layer: unknown) => ManagedRuntime.make(base);',
].join('\n');

describe('scanClockRuntimeFactories (characterization)', () => {
  it('[T-1365] lists an exported arrow factory and an overloaded function, importers in path order', () => {
    const found = scanClockRuntimeFactories(
      new Map([
        ['/p/handler.ts', HANDLER],
        [
          '/p/b.ts',
          "import { makeRuntime as mk } from './handler.ts';\nexport const fake = fakeClock();\nexport const r = mk(1);",
        ],
        [
          '/p/a.ts',
          "import { overloaded, makeRuntime } from './handler.ts';\nexport const c = Clock.Clock;\nexport const r = [overloaded(1), makeRuntime(2)];",
        ],
      ]),
    );
    expect([...found.exports.entries()]).toStrictEqual([
      ['/p/handler.ts', ['makeRuntime', 'overloaded']],
    ]);
    expect([...found.imports.entries()]).toStrictEqual([
      ['/p/a.ts', ['makeRuntime', 'overloaded']],
      ['/p/b.ts', ['mk']],
    ]);
  });

  it('[T-1365] a factory over a constant is not hinted (invalid input)', () => {
    const found = scanClockRuntimeFactories(
      new Map([
        ['/p/handler.ts', HANDLER],
        [
          '/p/a.ts',
          "import { constant } from './handler.ts';\nexport const t = TestClock;\nexport const r = constant(1);",
        ],
      ]),
    );
    expect(found.exports.size).toBe(0);
    expect(found.imports.size).toBe(0);
  });
});
