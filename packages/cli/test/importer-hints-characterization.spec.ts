/*
# Feature: importer hint scanners keep their answers while they are split into smaller functions (T-1365)

Characterization of `scanFactoryMapImports` and `scanClockRuntimeFactories` (compose/importers.ts) before the
complexity refactor: every shape the scanners accept or refuse today is pinned here.

  Scenario: the factory-map scan accepts object literals of functions, spreads, aliases and calls of local arrows
    Given maps.ts exports `direct` (arrow, function expression and method members), `spread` (a spread of direct plus an
      arrow), `alias` (= direct), `called` (a call of a local arrow whose expression body is a map), `factory` (an arrow
      returning a map), `parens` (a parenthesised map) and `shallow` (a chain of three constants ending in a map)
    And use.ts imports all of them, one under a local alias
    Then use.ts lists exactly those local names, sorted

  Scenario: the factory-map scan refuses other shapes (invalid input)
    Given maps.ts exports an empty object, an object with a non-function member, a map written `as const`, an arrow with
      a block body, a call of that arrow, a function declaration, a call of an imported function, a call of a local
      helper that returns a number and `deep` (a chain of five constants ending in a map, beyond the depth limit)
    When use.ts imports only those
    Then the scan is empty

  Scenario: the factory-map scan follows re-exports and keeps importers in path order
    Given index.ts re-exports `direct` as `renamed` and two importers import it, one through index.ts
    Then both importers are listed, in path order

  Scenario: the factory-map scan ignores unparsable files, package imports and unknown names (exceptional)
    Given an importer with a syntax error, an importer of a package and an importer of a name maps.ts does not export
    Then none of them is listed

  Scenario: the clock scan accepts an exported arrow factory and skips a body-less overload
    Given handler.ts exports an arrow `makeRuntime = (layer) => ManagedRuntime.make(layer)` and an overload
      declaration without a body before its implementation
    And two clock-pinning importers import the arrow, one of them also the overloaded function
    Then handler.ts lists both factories and both importers list their local names, in path order

  Scenario: a factory that builds the runtime over something other than its parameter is not hinted (invalid input)
    Given an exported arrow that builds the runtime over a constant, and an importer that pins a clock with TestClock
    Then the scan is empty

Unit tests are generated from this BDD description.
*/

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
    expect([...found.entries()]).toEqual([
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
    expect([...found.entries()]).toEqual([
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
    expect([...found.exports.entries()]).toEqual([
      ['/p/handler.ts', ['makeRuntime', 'overloaded']],
    ]);
    expect([...found.imports.entries()]).toEqual([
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
