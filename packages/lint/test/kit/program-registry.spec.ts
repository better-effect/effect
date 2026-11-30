/*
Feature: Per-process program registry
  As a rule author of the cross-file rules (unique-tag, suggest-extract)
  I want a shared store keyed by package that survives between files of one lint process
  So that duplicates across files are seen without reading the other files (S-lint-05)

  Scenario: package key of a file
    Given a directory with a package.json and a file in a nested subdirectory
    Then packageKeyOf returns the directory of the nearest package.json

  Scenario: the nearest package wins
    Given a package.json at the root and another in packages/inner
    Then a file in packages/inner has the inner directory as key

  Scenario: contents are never read
    Given a package.json whose contents are not valid JSON
    Then packageKeyOf still returns its directory

  Scenario: a file outside any package
    Given a file in a directory tree without a package.json
    Then packageKeyOf returns the empty string

  Scenario: a missing file or an empty name
    Given a file name that does not exist, or an empty string
    Then packageKeyOf does not throw and returns the key of its nearest existing package, or the empty string

  Scenario: two files share a key
    Given files a.ts and b.ts store values under the same key
    Then others(key, 'a.ts') returns the entries of b.ts only, with their file names

  Scenario: a re-lint does not duplicate
    Given a.ts stores values twice under the same key
    Then others(key, 'b.ts') returns only the latest values of a.ts

  Scenario: a re-lint with no values clears the file
    Given a.ts stores values and then an empty list
    Then others(key, 'b.ts') is empty

  Scenario: packages are separate keys
    Given values stored under two different keys
    Then each key returns only its own entries

  Scenario: rules are separate registries
    Given two rule ids storing under the same key and file
    Then each registry returns only its own entries

  Scenario: nothing stored
    Given an unknown key
    Then others returns an empty list

  Scenario: reset
    Given entries in two rule registries
    Then resetRegistries empties both

Unit tests are generated from this BDD description.
*/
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
    expect(registry.others('pkg', 'a.ts')).toEqual([{ file: 'b.ts', value: 'B' }]);
  });

  it('replaces a file on re-lint instead of duplicating', () => {
    const registry = registryFor<string>('unique-tag');
    registry.replaceFile('pkg', 'a.ts', ['A1']);
    registry.replaceFile('pkg', 'a.ts', ['A2']);
    expect(registry.others('pkg', 'b.ts')).toEqual([{ file: 'a.ts', value: 'A2' }]);
  });

  it('clears a file that is replaced with no values', () => {
    const registry = registryFor<string>('unique-tag');
    registry.replaceFile('pkg', 'a.ts', ['A']);
    registry.replaceFile('pkg', 'a.ts', []);
    expect(registry.others('pkg', 'b.ts')).toEqual([]);
  });

  it('keeps several values of one file', () => {
    const registry = registryFor<string>('unique-tag');
    registry.replaceFile('pkg', 'a.ts', ['A1', 'A2']);
    expect(registry.others('pkg', 'b.ts').map((entry) => entry.value)).toEqual(['A1', 'A2']);
  });

  it('separates packages by key', () => {
    const registry = registryFor<string>('unique-tag');
    registry.replaceFile('one', 'a.ts', ['A']);
    registry.replaceFile('two', 'b.ts', ['B']);
    expect(registry.others('one', 'z.ts')).toEqual([{ file: 'a.ts', value: 'A' }]);
    expect(registry.others('two', 'z.ts')).toEqual([{ file: 'b.ts', value: 'B' }]);
  });

  it('separates rules', () => {
    const first = registryFor<string>('unique-tag');
    const second = registryFor<string>('suggest-extract');
    first.replaceFile('pkg', 'a.ts', ['A']);
    second.replaceFile('pkg', 'a.ts', ['S']);
    expect(first.others('pkg', 'b.ts').map((entry) => entry.value)).toEqual(['A']);
    expect(second.others('pkg', 'b.ts').map((entry) => entry.value)).toEqual(['S']);
  });

  it('shares one registry per rule id', () => {
    registryFor<string>('unique-tag').replaceFile('pkg', 'a.ts', ['A']);
    expect(registryFor<string>('unique-tag').others('pkg', 'b.ts')).toHaveLength(1);
  });

  it('returns an empty list for an unknown key', () => {
    expect(registryFor<string>('unique-tag').others('nothing', 'a.ts')).toEqual([]);
  });
});

describe('resetRegistries', () => {
  it('empties every rule registry', () => {
    const first = registryFor<string>('unique-tag');
    const second = registryFor<string>('suggest-extract');
    first.replaceFile('pkg', 'a.ts', ['A']);
    second.replaceFile('pkg', 'a.ts', ['S']);
    resetRegistries();
    expect(first.others('pkg', 'b.ts')).toEqual([]);
    expect(second.others('pkg', 'b.ts')).toEqual([]);
    expect(registryFor<string>('unique-tag').others('pkg', 'b.ts')).toEqual([]);
  });
});
