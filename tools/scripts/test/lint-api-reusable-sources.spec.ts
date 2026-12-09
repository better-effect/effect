import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { unreachable } from '@better-effect/core';
import { afterEach, describe, expect, it } from '@rstest/core';
import {
  checkRepository,
  createReusableSources,
  formatFinding,
  publicEntries,
  readPublicApi,
} from '../lint-api.ts';
import type { ReusableSources } from '../lint-api.ts';
import { syncTwinNaming } from '../lint-api/sync-twin-naming.ts';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';

const CHECK_TIMEOUT_MS = 60_000;
const INDEX_FILE = 'packages/demo/src/index.ts';
const LIBRARY_FOLDER = '/node_modules/';
const KEY_SEPARATOR = '|';
const FIRST_SOURCE = 'export function readSync(path: string): string { return path; }\n';
const SECOND_SOURCE = 'export function scanSync(path: string): string { return path; }\n';

const demoRoot = (source: string): string => createFixtureRoot({ demo: source });

const apiOf = (root: string, reusable?: ReusableSources) =>
  readPublicApi(root, publicEntries(root), reusable);

function libraryFileOf(root: string, reusable?: ReusableSources) {
  const found = apiOf(root, reusable)
    .program.getSourceFiles()
    .find((file) => file.fileName.includes(LIBRARY_FOLDER));
  return found ?? unreachable('the program holds no file below node_modules');
}

const namesOf = (root: string, reusable?: ReusableSources): readonly string[] =>
  apiOf(root, reusable).signatures.map(({ name }) => name);

describe('lint-api reusable sources', () => {
  afterEach(removeFixtureRoots);

  it('[SR-01] [regression] createReusableSources gives a new empty map each time', () => {
    const first = createReusableSources();
    const second = createReusableSources();
    expect(first.size).toBe(0);
    expect(second.size).toBe(0);
    expect(first).not.toBe(second);
  });

  it(
    '[SR-02] two reads with one map share the library source files',
    () => {
      const reusable = createReusableSources();
      const first = libraryFileOf(demoRoot(FIRST_SOURCE), reusable);
      const second = libraryFileOf(demoRoot(SECOND_SOURCE), reusable);
      expect(second).toBe(first);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[SR-03] [regression] two reads without a map parse the library source files again',
    () => {
      const first = libraryFileOf(demoRoot(FIRST_SOURCE));
      const second = libraryFileOf(demoRoot(SECOND_SOURCE));
      expect(second).not.toBe(first);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[SR-04] signatures and findings equal those of a read without a map',
    () => {
      const root = demoRoot(FIRST_SOURCE);
      const plain = checkRepository(root, [syncTwinNaming]);
      const reused = checkRepository(root, [syncTwinNaming], createReusableSources());
      expect(plain.findings.length).toBeGreaterThan(0);
      expect(reused.signatures).toStrictEqual(plain.signatures);
      expect(reused.findings.map(formatFinding)).toStrictEqual(plain.findings.map(formatFinding));
      expect(apiOf(root, createReusableSources()).signatures).toStrictEqual(apiOf(root).signatures);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[SR-05] a changed file of the checked root is read again with a map',
    () => {
      const reusable = createReusableSources();
      const root = demoRoot(FIRST_SOURCE);
      expect(namesOf(root, reusable)).toStrictEqual(['readSync']);
      writeFileSync(path.join(root, INDEX_FILE), SECOND_SOURCE);
      expect(namesOf(root, reusable)).toStrictEqual(['scanSync']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[SR-06] only files below a node_modules folder are kept in the map',
    () => {
      const reusable = createReusableSources();
      apiOf(demoRoot(FIRST_SOURCE), reusable);
      const files = [...reusable.keys()].map((key) => key.split(KEY_SEPARATOR)[0] ?? '');
      expect(files.length).toBeGreaterThan(0);
      for (const file of files) {
        expect(file).toContain(LIBRARY_FOLDER);
      }
      expect(files.some((file) => file.includes(INDEX_FILE))).toBe(false);
    },
    CHECK_TIMEOUT_MS,
  );
});
