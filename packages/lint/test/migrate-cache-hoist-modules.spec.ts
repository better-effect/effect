import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { lineCount, relativeTargets } from './support/module-split.ts';

const MODULE_DIR = resolve(import.meta.dirname, '../src/rules/migrate-cache');
const ENTRY_NAME = 'hoist.ts';
const ENTRY_PATH = join(MODULE_DIR, ENTRY_NAME);
const MODULE_NAME = 'memo-reach.ts';
const MODULE_PATH = join(MODULE_DIR, MODULE_NAME);
const MODULE_LINE_LIMIT = 400;

const REACH_EXPORTS: readonly string[] = [
  'isProvidedOp',
  'programOf',
  'reachesRunner',
  'useWrapperOf',
];
const ENTRY_EXPORTS: readonly string[] = [
  'hoistEdits',
  'hoistsFromGenerator',
  'planHoist',
  'programNode',
  ...REACH_EXPORTS,
];

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

async function load(path: string): Promise<Readonly<Record<string, unknown>>> {
  const loaded: unknown = await import(pathToFileURL(path).href);
  assert(isObject(loaded), `${path} did not load as a module`);
  return loaded;
}

describe('lint/migrate-cache-hoist-modules', () => {
  it('[HM-01] [regression] the entry keeps its eight runtime exports', async () => {
    const entry = await load(ENTRY_PATH);
    expect(Object.keys(entry).toSorted()).toStrictEqual([...ENTRY_EXPORTS].toSorted());
  });

  it('[HM-02] the module exports the four reach readers and the entry passes the same values on', async () => {
    expect(existsSync(MODULE_PATH)).toBe(true);
    const reach = await load(MODULE_PATH);
    const entry = await load(ENTRY_PATH);
    expect(Object.keys(reach).toSorted()).toStrictEqual([...REACH_EXPORTS].toSorted());
    for (const name of REACH_EXPORTS) {
      expect(entry[name], name).toBe(reach[name]);
    }
  });

  it('[HM-03] the entry and the module stay within 400 lines', () => {
    const full = 'line\n'.repeat(MODULE_LINE_LIMIT);
    expect(lineCount(`${full}line\n`)).toBe(MODULE_LINE_LIMIT + 1);
    expect(lineCount(`${full}line`)).toBe(MODULE_LINE_LIMIT + 1);
    expect(lineCount(full)).toBe(MODULE_LINE_LIMIT);
    expect(lineCount('')).toBe(0);

    expect(existsSync(MODULE_PATH)).toBe(true);
    const tooLong = [ENTRY_PATH, MODULE_PATH].filter(
      (path) => lineCount(readFileSync(path, 'utf8')) > MODULE_LINE_LIMIT,
    );
    expect(tooLong).toStrictEqual([]);
  });

  it('[HM-04] the module does not depend on the entry', () => {
    expect(
      relativeTargets(
        join(MODULE_DIR, 'spelling.ts'),
        "import type { HoistPlan } from './hoist.js';",
      ),
    ).toStrictEqual([ENTRY_PATH]);
    expect(existsSync(MODULE_PATH)).toBe(true);
    expect(relativeTargets(MODULE_PATH, readFileSync(MODULE_PATH, 'utf8'))).not.toContain(
      ENTRY_PATH,
    );
  });
});
