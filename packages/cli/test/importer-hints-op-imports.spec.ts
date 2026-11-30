/*
# Feature: importer scan lists imported names whose definition is an op now (T-1410)

The scan reads the current text of every file, so it runs before each codemod pass. Only a definition that is an `op(...)` today is listed (an `Effect.gen` / `Effect.fn` marker is not: migrate-gen may turn it into a plain function, and the `op(...)` marker it leaves behind does not disappear again).

Scenario: an exported function that returns `op(...)(...)` is listed for its importer
  Given `key.ts` exports `const requireKey = (v: string) => op<...>('requireKey')(async () => ...)` and `key.test.ts` imports it
  Then `key.test.ts` lists `requireKey`

Scenario: block bodies, function declarations and aliased imports of the builder are read
  Given an exported function declaration with `return op('n')(...)` and a file that imports `op as opOp`
  Then both are listed, and the importer lists the local alias of the import

Scenario: a definition that is still an Effect.gen / Effect.fn, or a plain function, is not listed (invalid)
  Given exports built with `Effect.fn('x')(function* ...)`, `Effect.gen` or an ordinary function
  Then the scan is empty

Scenario: a function that only builds an op in a nested callback is not listed (invalid)
  Given an exported function whose `op(...)` call sits inside a nested function it does not return
  Then the scan is empty

Scenario: re-exports are followed, unparsable files and package imports are ignored (exceptional)
  Given `index.ts` re-exporting `requireKey`, an importer with a syntax error, and an import from a package
  Then the re-export importer is listed and the others give nothing

Scenario: the result changes when the definition changes (re-read per pass)
  Given the same project scanned before and after the exporting file is migrated
  Then the first scan is empty and the second lists the importer

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { scanOpImports } from '../src/compose/importers.ts';

const OP_KEY = [
  "import { op } from '@better-effect/core';",
  'export const requireKey = (value: string) =>',
  "  op<{ errors: Error }>('requireKey')(async ({ fail }) => {",
  "    if (value === '') return fail(new Error('empty'));",
  '    return value;',
  '  });',
].join('\n');

const IMPORTER = [
  "import { requireKey } from './key.ts';",
  "export const check = () => requireKey('a');",
].join('\n');

const sources = (key: string, importer = IMPORTER): ReadonlyMap<string, string> =>
  new Map([
    ['/p/key.ts', key],
    ['/p/key.test.ts', importer],
  ]);

describe('scanOpImports', () => {
  it('[T-1410] lists an imported function that returns op(...)(...)', () => {
    expect(scanOpImports(sources(OP_KEY)).get('/p/key.test.ts')).toEqual(['requireKey']);
  });

  it('[T-1410] reads block bodies, function declarations and an aliased builder', () => {
    const key = [
      "import { op as opOp } from '@better-effect/core';",
      'export function declared(v: string) {',
      '  const trimmed = v.trim();',
      "  return opOp('declared')(async () => trimmed);",
      '}',
      'export const block = (v: string) => {',
      "  return opOp('block')(async () => v);",
      '};',
    ].join('\n');
    const importer = [
      "import { declared, block as renamed } from './key.ts';",
      "export const a = [declared('x'), renamed('y')];",
    ].join('\n');
    expect(scanOpImports(sources(key, importer)).get('/p/key.test.ts')).toEqual([
      'declared',
      'renamed',
    ]);
  });

  it('[T-1410] does not list an Effect.fn, an Effect.gen or a plain function (invalid input)', () => {
    const key = [
      "import { Effect } from 'effect';",
      "export const viaFn = Effect.fn('viaFn')(function* () { return 1; });",
      'export const viaGen = () => Effect.gen(function* () { return 1; });',
      'export const plain = (v: string) => v.trim();',
    ].join('\n');
    const importer = [
      "import { viaFn, viaGen, plain } from './key.ts';",
      'export const all = [viaFn, viaGen, plain];',
    ].join('\n');
    expect(scanOpImports(sources(key, importer)).size).toBe(0);
  });

  it('[T-1410] does not list a function that only builds an op in a nested callback (invalid input)', () => {
    const key = [
      "import { op } from '@better-effect/core';",
      'export const lazy = (v: string) => {',
      "  const later = () => op('later')(async () => v);",
      '  return later;',
      '};',
    ].join('\n');
    const importer = ["import { lazy } from './key.ts';", "export const l = lazy('x');"].join('\n');
    expect(scanOpImports(sources(key, importer)).size).toBe(0);
  });

  it('[T-1410] follows a re-export; an unparsable file and a package import give nothing (exceptional)', () => {
    const all = new Map([
      ['/p/key.ts', OP_KEY],
      ['/p/index.ts', "export { requireKey } from './key.ts';"],
      [
        '/p/via-index.test.ts',
        "import { requireKey } from './index.ts';\nexport const k = requireKey;",
      ],
      ['/p/broken.test.ts', "import { requireKey } from './key.ts';\nconst = ;"],
      [
        '/p/package.test.ts',
        "import { requireKey } from 'some-package';\nexport const k = requireKey;",
      ],
    ]);
    const found = scanOpImports(all);
    expect([...found.keys()]).toEqual(['/p/via-index.test.ts']);
    expect(found.get('/p/via-index.test.ts')).toEqual(['requireKey']);
  });

  it('[T-1410] reads the current text, so a migrated definition is found on the next scan', () => {
    const before = [
      "import { Effect } from 'effect';",
      "export const requireKey = Effect.fn('requireKey')(function* (v: string) { return v; });",
    ].join('\n');
    expect(scanOpImports(sources(before)).size).toBe(0);
    expect(scanOpImports(sources(OP_KEY)).size).toBe(1);
  });
});
