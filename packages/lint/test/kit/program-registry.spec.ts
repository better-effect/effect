import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { packageKeyOf, registryFor, resetRegistries } from '../../src/kit/program-registry.ts';

let root = '';

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'be-registry-')));
  resetRegistries();
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  resetRegistries();
});

describe('packageKeyOf', () => {
  it('returns the directory of the nearest package.json', () => {
    writeFileSync(join(root, 'package.json'), '{}');
    mkdirSync(join(root, 'src', 'deep'), { recursive: true });
    expect(packageKeyOf(join(root, 'src', 'deep', 'a.ts'))).toBe(root);
  });

  it('prefers the nearest package over an outer one', () => {
    writeFileSync(join(root, 'package.json'), '{}');
    const inner = join(root, 'packages', 'inner');
    mkdirSync(join(inner, 'src'), { recursive: true });
    writeFileSync(join(inner, 'package.json'), '{}');
    expect(packageKeyOf(join(inner, 'src', 'a.ts'))).toBe(inner);
    expect(packageKeyOf(join(root, 'a.ts'))).toBe(root);
  });

  it('never reads the contents', () => {
    writeFileSync(join(root, 'package.json'), '{ not json');
    expect(packageKeyOf(join(root, 'a.ts'))).toBe(root);
  });

  it('returns the empty string outside any package', () => {
    mkdirSync(join(root, 'loose'), { recursive: true });
    expect(packageKeyOf(join(root, 'loose', 'a.ts'))).toBe('');
  });

  it('does not throw for a missing file or an empty name', () => {
    writeFileSync(join(root, 'package.json'), '{}');
    expect(packageKeyOf(join(root, 'missing', 'nested', 'a.ts'))).toBe(root);
    expect(packageKeyOf('')).toBe('');
  });
});

describe('registryFor', () => {
  it('shows a file the entries of the other files under a key', () => {
    const registry = registryFor<string>('unique-tag');
    registry.replaceFile('pkg', 'a.ts', ['A']);
    registry.replaceFile('pkg', 'b.ts', ['B']);
    expect(registry.others('pkg', 'a.ts')).toStrictEqual([{ file: 'b.ts', value: 'B' }]);
  });

  it('replaces a file on re-lint instead of duplicating', () => {
    const registry = registryFor<string>('unique-tag');
    registry.replaceFile('pkg', 'a.ts', ['A1']);
    registry.replaceFile('pkg', 'a.ts', ['A2']);
    expect(registry.others('pkg', 'b.ts')).toStrictEqual([{ file: 'a.ts', value: 'A2' }]);
  });

  it('clears a file that is replaced with no values', () => {
    const registry = registryFor<string>('unique-tag');
    registry.replaceFile('pkg', 'a.ts', ['A']);
    registry.replaceFile('pkg', 'a.ts', []);
    expect(registry.others('pkg', 'b.ts')).toStrictEqual([]);
  });

  it('keeps several values of one file', () => {
    const registry = registryFor<string>('unique-tag');
    registry.replaceFile('pkg', 'a.ts', ['A1', 'A2']);
    expect(registry.others('pkg', 'b.ts').map((entry) => entry.value)).toStrictEqual(['A1', 'A2']);
  });

  it('separates packages by key', () => {
    const registry = registryFor<string>('unique-tag');
    registry.replaceFile('one', 'a.ts', ['A']);
    registry.replaceFile('two', 'b.ts', ['B']);
    expect(registry.others('one', 'z.ts')).toStrictEqual([{ file: 'a.ts', value: 'A' }]);
    expect(registry.others('two', 'z.ts')).toStrictEqual([{ file: 'b.ts', value: 'B' }]);
  });

  it('separates rules', () => {
    const first = registryFor<string>('unique-tag');
    const second = registryFor<string>('suggest-extract');
    first.replaceFile('pkg', 'a.ts', ['A']);
    second.replaceFile('pkg', 'a.ts', ['S']);
    expect(first.others('pkg', 'b.ts').map((entry) => entry.value)).toStrictEqual(['A']);
    expect(second.others('pkg', 'b.ts').map((entry) => entry.value)).toStrictEqual(['S']);
  });

  it('shares one registry per rule id', () => {
    registryFor<string>('unique-tag').replaceFile('pkg', 'a.ts', ['A']);
    expect(registryFor<string>('unique-tag').others('pkg', 'b.ts')).toHaveLength(1);
  });

  it('returns an empty list for an unknown key', () => {
    expect(registryFor<string>('unique-tag').others('nothing', 'a.ts')).toStrictEqual([]);
  });
});

describe('resetRegistries', () => {
  it('empties every rule registry', () => {
    const first = registryFor<string>('unique-tag');
    const second = registryFor<string>('suggest-extract');
    first.replaceFile('pkg', 'a.ts', ['A']);
    second.replaceFile('pkg', 'a.ts', ['S']);
    resetRegistries();
    expect(first.others('pkg', 'b.ts')).toStrictEqual([]);
    expect(second.others('pkg', 'b.ts')).toStrictEqual([]);
    expect(registryFor<string>('unique-tag').others('pkg', 'b.ts')).toStrictEqual([]);
  });
});
