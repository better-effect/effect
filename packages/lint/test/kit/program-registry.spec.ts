import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRegistry, packageKeyOf } from '../../src/kit/program-registry.ts';

let root = '';

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'be-registry-')));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('packageKeyOf', () => {
  it('[MS-27] returns the directory of the nearest package.json', () => {
    writeFileSync(join(root, 'package.json'), '{}');
    mkdirSync(join(root, 'src', 'deep'), { recursive: true });
    expect(packageKeyOf(join(root, 'src', 'deep', 'a.ts'))).toBe(root);
  });

  it('[MS-28] prefers the nearest package over an outer one', () => {
    writeFileSync(join(root, 'package.json'), '{}');
    const inner = join(root, 'packages', 'inner');
    mkdirSync(join(inner, 'src'), { recursive: true });
    writeFileSync(join(inner, 'package.json'), '{}');
    expect(packageKeyOf(join(inner, 'src', 'a.ts'))).toBe(inner);
    expect(packageKeyOf(join(root, 'a.ts'))).toBe(root);
  });

  it('[MS-29] never reads the contents', () => {
    writeFileSync(join(root, 'package.json'), '{ not json');
    expect(packageKeyOf(join(root, 'a.ts'))).toBe(root);
  });

  it('[MS-30] returns the empty string outside any package', () => {
    mkdirSync(join(root, 'loose'), { recursive: true });
    expect(packageKeyOf(join(root, 'loose', 'a.ts'))).toBe('');
  });

  it('[MS-31] does not throw for a missing file or an empty name', () => {
    writeFileSync(join(root, 'package.json'), '{}');
    expect(packageKeyOf(join(root, 'missing', 'nested', 'a.ts'))).toBe(root);
    expect(packageKeyOf('')).toBe('');
  });

  it('[MS-04] sees a package.json created after an earlier lookup of the same path', () => {
    const file = join(root, 'late', 'a.ts');
    mkdirSync(join(root, 'late'), { recursive: true });
    expect(packageKeyOf(file)).toBe('');
    writeFileSync(join(root, 'late', 'package.json'), '{}');
    expect(packageKeyOf(file)).toBe(join(root, 'late'));
  });
});

describe('program-registry exports', () => {
  it('[MS-05] exports exactly createRegistry and packageKeyOf', async () => {
    const loaded = await import('../../src/kit/program-registry.ts');
    expect(Object.keys(loaded).toSorted()).toStrictEqual(['createRegistry', 'packageKeyOf']);
  });
});

describe('createRegistry', () => {
  it('[MS-03] shows a file the entries of the other files under a key', () => {
    const registry = createRegistry<string>();
    registry.replaceFile('pkg', 'a.ts', ['A']);
    registry.replaceFile('pkg', 'b.ts', ['B']);
    expect(registry.others('pkg', 'a.ts')).toStrictEqual([{ file: 'b.ts', value: 'B' }]);
  });

  it('[MS-03] replaces a file on re-lint instead of duplicating', () => {
    const registry = createRegistry<string>();
    registry.replaceFile('pkg', 'a.ts', ['A1']);
    registry.replaceFile('pkg', 'a.ts', ['A2']);
    expect(registry.others('pkg', 'b.ts')).toStrictEqual([{ file: 'a.ts', value: 'A2' }]);
  });

  it('[MS-03] clears a file that is replaced with no values', () => {
    const registry = createRegistry<string>();
    registry.replaceFile('pkg', 'a.ts', ['A']);
    registry.replaceFile('pkg', 'a.ts', []);
    expect(registry.others('pkg', 'b.ts')).toStrictEqual([]);
  });

  it('[MS-03] keeps several values of one file', () => {
    const registry = createRegistry<string>();
    registry.replaceFile('pkg', 'a.ts', ['A1', 'A2']);
    expect(registry.others('pkg', 'b.ts').map((entry) => entry.value)).toStrictEqual(['A1', 'A2']);
  });

  it('[MS-03] separates packages by key', () => {
    const registry = createRegistry<string>();
    registry.replaceFile('one', 'a.ts', ['A']);
    registry.replaceFile('two', 'b.ts', ['B']);
    expect(registry.others('one', 'z.ts')).toStrictEqual([{ file: 'a.ts', value: 'A' }]);
    expect(registry.others('two', 'z.ts')).toStrictEqual([{ file: 'b.ts', value: 'B' }]);
  });

  it('[MS-02] two registries share nothing', () => {
    const first = createRegistry<string>();
    const second = createRegistry<string>();
    first.replaceFile('pkg', 'a.ts', ['A']);
    expect(second.others('pkg', 'b.ts')).toStrictEqual([]);
    second.replaceFile('pkg', 'a.ts', ['S']);
    expect(first.others('pkg', 'b.ts').map((entry) => entry.value)).toStrictEqual(['A']);
    expect(second.others('pkg', 'b.ts').map((entry) => entry.value)).toStrictEqual(['S']);
  });

  it('[MS-03] returns an empty list for an unknown key', () => {
    expect(createRegistry<string>().others('nothing', 'a.ts')).toStrictEqual([]);
  });
});
