import { describe, expect, it } from '@rstest/core';
import { scanOpImports } from '../src/compose/importers.ts';
import { PIPELINE_TEST_TIMEOUT_MS } from './support/project.ts';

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
  it(
    '[T-1410] lists an imported function that returns op(...)(...)',
    () => {
      expect(scanOpImports(sources(OP_KEY)).get('/p/key.test.ts')).toStrictEqual(['requireKey']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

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
    expect(scanOpImports(sources(key, importer)).get('/p/key.test.ts')).toStrictEqual([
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
    expect([...found.keys()]).toStrictEqual(['/p/via-index.test.ts']);
    expect(found.get('/p/via-index.test.ts')).toStrictEqual(['requireKey']);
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
