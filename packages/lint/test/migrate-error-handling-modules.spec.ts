import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { lineCount, relativeTargets } from './support/module-split.ts';

const RULES_DIR = resolve(import.meta.dirname, '../src/rules');
const ENTRY_NAME = 'migrate-error-handling.ts';
const ENTRY_PATH = join(RULES_DIR, ENTRY_NAME);
const MODULE_NAME = 'migrate-error-handling/recover.ts';
const MODULE_PATH = join(RULES_DIR, MODULE_NAME);
const MODULE_LINE_LIMIT = 400;
const ENTRY_EXPORTS: readonly string[] = ['migrateErrorHandlingRule'];
const MODULE_EXPORTS: readonly string[] = [
  'isFunction',
  'isMemberCallee',
  'planCatchTag',
  'planCatchTags',
];

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

async function load(name: string): Promise<Readonly<Record<string, unknown>>> {
  const loaded: unknown = await import(pathToFileURL(join(RULES_DIR, name)).href);
  assert(isObject(loaded), `${name} did not load as a module`);
  return loaded;
}

describe('lint/migrate-error-handling-modules', () => {
  it('[EH-01] [regression] the entry keeps its one runtime export (valid)', async () => {
    const entry = await load(ENTRY_NAME);

    expect(Object.keys(entry).toSorted()).toStrictEqual([...ENTRY_EXPORTS].toSorted());
  });

  it('[EH-02] the recover module exports exactly its four names (valid)', async () => {
    expect(existsSync(MODULE_PATH)).toBe(true);

    const loaded = await load(MODULE_NAME);

    expect(Object.keys(loaded).toSorted()).toStrictEqual([...MODULE_EXPORTS].toSorted());
  });

  it('[EH-03] the entry and the recover module stay within 400 lines (exceptional)', () => {
    const full = 'line\n'.repeat(MODULE_LINE_LIMIT);
    expect(lineCount(`${full}line\n`)).toBe(MODULE_LINE_LIMIT + 1);
    expect(lineCount(`${full}line`)).toBe(MODULE_LINE_LIMIT + 1);
    expect(lineCount(full)).toBe(MODULE_LINE_LIMIT);
    expect(lineCount('')).toBe(0);

    expect(existsSync(MODULE_PATH)).toBe(true);
    const tooLong = [ENTRY_NAME, MODULE_NAME].filter(
      (name) => lineCount(readFileSync(join(RULES_DIR, name), 'utf8')) > MODULE_LINE_LIMIT,
    );
    expect(tooLong).toStrictEqual([]);
  });

  it('[EH-04] the recover module does not depend on the entry (invalid)', () => {
    const spelling = join(RULES_DIR, 'migrate-error-handling', 'spelling.ts');
    expect(
      relativeTargets(spelling, "import type { YagniRule } from '../migrate-error-handling.js';"),
    ).toStrictEqual([ENTRY_PATH]);

    expect(existsSync(MODULE_PATH)).toBe(true);
    expect(relativeTargets(MODULE_PATH, readFileSync(MODULE_PATH, 'utf8'))).not.toContain(
      ENTRY_PATH,
    );
    expect(relativeTargets(ENTRY_PATH, readFileSync(ENTRY_PATH, 'utf8'))).toContain(MODULE_PATH);
  });
});
