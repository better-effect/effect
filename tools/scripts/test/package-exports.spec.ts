import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { listExports, readPackages, resolveMainEntry } from '../package-exports.ts';
import { messageOf } from '@better-effect/tools-test-support/results';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';

let root = '';
const write = (file: string, content: string): string => {
  const full = path.join(root, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content);
  return full;
};

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'package-exports-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('listExports', () => {
  it('lists names, kinds and lines', () => {
    const file = write(
      'a.ts',
      'export function f(): void {}\nexport const c = 1;\nexport class K {}\nexport interface I {}\nexport type T = string;\n',
    );
    const found = assertOk(listExports([file], root)).get(file) ?? [];
    expect(found.map((e) => [e.name, e.kinds.join('+'), e.line])).toStrictEqual([
      ['f', 'function', 1],
      ['c', 'const', 2],
      ['K', 'class', 3],
      ['I', 'interface', 4],
      ['T', 'type', 5],
    ]);
  });

  it('resolves named and type-only re-exports to the original declaration', () => {
    write('impl.ts', 'export const value = 1;\nexport interface Shape {}\n');
    const index = write(
      'index.ts',
      "export { value } from './impl.ts';\nexport type { Shape } from './impl.ts';\n",
    );
    const found = assertOk(listExports([index], root)).get(index) ?? [];
    expect(found.map((e) => [e.name, e.kinds.join('+'), e.file])).toStrictEqual([
      ['value', 'const', 'impl.ts'],
      ['Shape', 'interface', 'impl.ts'],
    ]);
  });

  it('a file with no exports lists nothing', () => {
    const file = write('empty.d.ts', 'export {};\n');
    expect(assertOk(listExports([file], root)).get(file)).toStrictEqual([]);
  });

  it('a file the program cannot read is an error', () => {
    expect(messageOf(listExports([path.join(root, 'nope.ts')], root))).toContain(
      'cannot read nope.ts',
    );
  });
});

describe('resolveMainEntry', () => {
  it('uses the source condition and reports a missing subpath', () => {
    write(
      'p/package.json',
      JSON.stringify({ exports: { '.': { types: './d.ts', '@better-effect/source': './s.ts' } } }),
    );
    expect(resolveMainEntry(path.join(root, 'p'), '.')).toStrictEqual({
      file: path.join(root, 'p/s.ts'),
    });
    expect(resolveMainEntry(path.join(root, 'p'), './shim').absent).toContain('no "./shim" entry');
  });
});

describe('readPackages', () => {
  it('maps each package name to its folder and skips folders without a name', () => {
    write('packages/alpha/package.json', JSON.stringify({ name: '@x/alpha' }));
    write('packages/other/package.json', JSON.stringify({ private: true }));
    write('packages/none/readme.md', '');
    expect(readPackages(root)).toStrictEqual(
      new Map([['@x/alpha', path.join(root, 'packages/alpha')]]),
    );
  });
});
