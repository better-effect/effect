import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { generate, main, SPEC_MAP } from '../api-map.ts';
import { messageOf, valueOf } from '@better-effect/tools-test-support/api-map-results';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';

const SPECS = 'docs/specs/api-sources';
const OUT = 'docs/api-map';
const DRAFTS: readonly string[] = ['recipe-one', 'recipe-two'];
const MAP_KEYS: readonly string[] = SPEC_MAP.map((entry) => entry.key);
const MAP_SPECS: readonly string[] = SPEC_MAP.map((entry) => entry.spec);

let root = '';
const capture = useConsoleCapture();
const writeSpecs = (files: readonly string[]): void => {
  const dir = path.join(root, SPECS);
  mkdirSync(dir, { recursive: true });
  for (const file of files) {
    writeFileSync(path.join(dir, file), 'export {};\n');
  }
};
const sharedKey = (key: string, specs: readonly string[]): string =>
  `spec key "${key}" is shared by ${String(specs.length)} spec entries (${specs.join(', ')}); give every entry its own key`;
const pagesOf = (keys: readonly string[]): readonly string[] =>
  ['README.md', ...keys.map((key) => `${key}.md`)].toSorted();

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'api-map-keys-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('every spec entry of the API map has its own key', () => {
  it('[AK-01] fails when two entries of the map share a key', async () => {
    writeSpecs(['alpha.d.ts', 'alpha-v2.d.ts']);
    const map = [
      { key: 'alpha', spec: 'alpha.d.ts' },
      { key: 'alpha', spec: 'alpha-v2.d.ts' },
    ];
    expect(messageOf(await generate(root, map))).toBe(
      sharedKey('alpha', ['alpha-v2.d.ts', 'alpha.d.ts']),
    );
  });

  it('[AK-02] fails when a draft found in the specs folder takes a key of the map', async () => {
    writeSpecs(['recipe-x-v1.d.ts', 'recipe-x.d.ts']);
    const map = [{ key: 'recipe-x', spec: 'recipe-x-v1.d.ts' }];
    expect(messageOf(await generate(root, map))).toBe(
      sharedKey('recipe-x', ['recipe-x-v1.d.ts', 'recipe-x.d.ts']),
    );
  });

  it('[AK-03] reports the first shared key in key order, with all its spec files', async () => {
    writeSpecs(['a1.d.ts', 'a2.d.ts', 'a3.d.ts', 'b1.d.ts', 'b2.d.ts']);
    const map = [
      { key: 'beta', spec: 'b1.d.ts' },
      { key: 'alpha', spec: 'a1.d.ts' },
      { key: 'beta', spec: 'b2.d.ts' },
      { key: 'alpha', spec: 'a2.d.ts' },
      { key: 'alpha', spec: 'a3.d.ts' },
    ];
    expect(messageOf(await generate(root, map))).toBe(
      sharedKey('alpha', ['a1.d.ts', 'a2.d.ts', 'a3.d.ts']),
    );
  });

  it('[AK-04] [regression] writes the map of the tool with two more drafts', async () => {
    writeSpecs([...MAP_SPECS, ...DRAFTS.map((key) => `${key}.d.ts`)]);
    expect(await main(['--root', root], root)).toBe(0);
    expect(capture.logs).toStrictEqual([
      `api-map: wrote ${String(SPEC_MAP.length + 3)} files to ${OUT}`,
    ]);
    expect(readdirSync(path.join(root, OUT)).toSorted()).toStrictEqual(
      pagesOf([...MAP_KEYS, ...DRAFTS]),
    );
  });

  it('[AK-05] [regression] generates one page per entry of the map of the tool', async () => {
    writeSpecs(MAP_SPECS);
    const out = valueOf(await generate(root));
    expect([...out.keys()].toSorted()).toStrictEqual(pagesOf(MAP_KEYS));
    expect(out.size).toBe(SPEC_MAP.length + 1);
  });
});
