/*
Feature: every spec entry of the API map has its own key
  As a maintainer
  I want the API map generator to refuse two spec entries with one key
  So that no page of the map is dropped without a word

  Each page of the map is named after the key of its spec entry. A key can come from the spec map of the tool or from an `adapter-` recipe draft found in the specs folder.
  A "root" below is a temporary folder that holds the specs folder `docs/architecture/specs/api-sources`, and every spec file in it holds `export {};`.
  "Generate" means the generator is called with the root and the map of the scenario.

  @PC-050 @EA-14
  Scenario: [AK-01] two entries of the map share a key (invalid)
    Given a root with the spec files `alpha.d.ts` and `alpha-v2.d.ts`
    And a map with an entry keyed `alpha` for `alpha.d.ts`, then an entry keyed `alpha` for `alpha-v2.d.ts`
    When the map is generated
    Then it throws an error whose message is exactly: spec key "alpha" is shared by 2 spec entries (alpha-v2.d.ts, alpha.d.ts); give every entry its own key

  @PC-050 @EA-14 @DL-05
  Scenario: [AK-02] a draft found in the specs folder takes a key of the map (invalid)
    Given a root with the spec files `adapter-x-v1.d.ts` and `adapter-x.d.ts`
    And a map with one entry keyed `adapter-x` for `adapter-x-v1.d.ts`, so that `adapter-x.d.ts` is found as a draft keyed `adapter-x`
    When the map is generated
    Then it throws an error whose message is exactly: spec key "adapter-x" is shared by 2 spec entries (adapter-x-v1.d.ts, adapter-x.d.ts); give every entry its own key

  @PC-050 @EA-14
  Scenario: [AK-03] of several shared keys, the first in key order is reported (invalid)
    Given a root with the spec files `a1.d.ts`, `a2.d.ts`, `a3.d.ts`, `b1.d.ts` and `b2.d.ts`
    And a map with these entries in this order: `beta` for `b1.d.ts`, `alpha` for `a1.d.ts`, `beta` for `b2.d.ts`, `alpha` for `a2.d.ts`, `alpha` for `a3.d.ts`
    When the map is generated
    Then it throws an error whose message is exactly: spec key "alpha" is shared by 3 spec entries (a1.d.ts, a2.d.ts, a3.d.ts); give every entry its own key

  @Q86
  Scenario: [AK-04] [regression] the command writes the map of the tool with two more drafts (valid)
    Given a root with a spec file for every entry of the spec map of the tool, and the drafts `adapter-one.d.ts` and `adapter-two.d.ts`
    When the command runs in the root with `--root` set to the root
    Then it returns 0 and prints exactly one line: api-map: wrote <n> files to docs/api-map, where <n> is the number of entries of the spec map plus 3
    And the folder `docs/api-map` holds `README.md`, one page for each entry of the spec map, `adapter-one.md` and `adapter-two.md`

  @Q86
  Scenario: [AK-05] [regression] the spec map of the tool shares no key (valid)
    Given a root with a spec file for every entry of the spec map of the tool
    When the map of the tool is generated
    Then it does not throw
    And the generated file names are exactly `README.md` and `<key>.md` for every entry of the spec map

Unit tests are generated from this BDD description.
*/
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { generate, main, SPEC_MAP } from '../api-map.ts';

const SPECS = 'docs/architecture/specs/api-sources';
const OUT = 'docs/api-map';
const DRAFTS: readonly string[] = ['adapter-one', 'adapter-two'];
const MAP_KEYS: readonly string[] = SPEC_MAP.map((entry) => entry.key);
const MAP_SPECS: readonly string[] = SPEC_MAP.map((entry) => entry.spec);

let root = '';
const writeSpecs = (files: readonly string[]): void => {
  const dir = path.join(root, SPECS);
  mkdirSync(dir, { recursive: true });
  for (const file of files) {
    writeFileSync(path.join(dir, file), 'export {};\n');
  }
};
const sharedKey = (key: string, specs: readonly string[]): Error =>
  new Error(
    `spec key "${key}" is shared by ${String(specs.length)} spec entries (${specs.join(', ')}); give every entry its own key`,
  );
/** README.md and one page per key, sorted. */
const pagesOf = (keys: readonly string[]): readonly string[] =>
  ['README.md', ...keys.map((key) => `${key}.md`)].sort();

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'api-map-keys-'));
});
afterEach(() => {
  rs.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

describe('every spec entry of the API map has its own key', () => {
  it('[AK-01] throws when two entries of the map share a key', () => {
    writeSpecs(['alpha.d.ts', 'alpha-v2.d.ts']);
    const map = [
      { key: 'alpha', spec: 'alpha.d.ts' },
      { key: 'alpha', spec: 'alpha-v2.d.ts' },
    ];
    expect(() => generate(root, map)).toThrow(sharedKey('alpha', ['alpha-v2.d.ts', 'alpha.d.ts']));
  });

  it('[AK-02] throws when a draft found in the specs folder takes a key of the map', () => {
    writeSpecs(['adapter-x-v1.d.ts', 'adapter-x.d.ts']);
    const map = [{ key: 'adapter-x', spec: 'adapter-x-v1.d.ts' }];
    expect(() => generate(root, map)).toThrow(
      sharedKey('adapter-x', ['adapter-x-v1.d.ts', 'adapter-x.d.ts']),
    );
  });

  it('[AK-03] reports the first shared key in key order, with all its spec files', () => {
    writeSpecs(['a1.d.ts', 'a2.d.ts', 'a3.d.ts', 'b1.d.ts', 'b2.d.ts']);
    const map = [
      { key: 'beta', spec: 'b1.d.ts' },
      { key: 'alpha', spec: 'a1.d.ts' },
      { key: 'beta', spec: 'b2.d.ts' },
      { key: 'alpha', spec: 'a2.d.ts' },
      { key: 'alpha', spec: 'a3.d.ts' },
    ];
    expect(() => generate(root, map)).toThrow(
      sharedKey('alpha', ['a1.d.ts', 'a2.d.ts', 'a3.d.ts']),
    );
  });

  it('[AK-04] [regression] writes the map of the tool with two more drafts', async () => {
    writeSpecs([...MAP_SPECS, ...DRAFTS.map((key) => `${key}.d.ts`)]);
    const logs = rs.spyOn(console, 'log').mockImplementation(() => undefined);
    expect(await main(['--root', root], root)).toBe(0);
    expect(logs.mock.calls).toEqual([
      [`api-map: wrote ${String(SPEC_MAP.length + 3)} files to ${OUT}`],
    ]);
    expect(readdirSync(path.join(root, OUT)).sort()).toEqual(pagesOf([...MAP_KEYS, ...DRAFTS]));
  });

  it('[AK-05] [regression] generates one page per entry of the map of the tool', () => {
    writeSpecs(MAP_SPECS);
    const out = generate(root);
    expect([...out.keys()].sort()).toEqual(pagesOf(MAP_KEYS));
    expect(out.size).toBe(SPEC_MAP.length + 1);
  });
});
