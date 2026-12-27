import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { lineCount, relativeTargets } from './support/module-split.ts';

const RULES_DIR = resolve(import.meta.dirname, '../src/rules');
const ENTRY_NAME = 'migrate-run.ts';
const ENTRY_PATH = join(RULES_DIR, ENTRY_NAME);
const RUN_CALLS_MODULE = 'migrate-run/run-calls.ts';
const PROVIDE_CALLS_MODULE = 'migrate-run/provide-calls.ts';
const MODULE_LINE_LIMIT = 400;

const ENTRY_EXPORTS: readonly string[] = ['migrateRunRule'];

const MODULE_EXPORTS: Readonly<Record<string, readonly string[]>> = {
  'migrate-run/run-env.ts': [
    'argumentsOf',
    'createRunEnv',
    'emptyRunState',
    'isPlainArgument',
    'plainPair',
  ],
  [RUN_CALLS_MODULE]: ['runnerChecks'],
  [PROVIDE_CALLS_MODULE]: ['provideCheck'],
};
const MODULE_NAMES = Object.keys(MODULE_EXPORTS);

const rulePath = (name: string): string => join(RULES_DIR, name);

const missingModules = (): readonly string[] =>
  MODULE_NAMES.filter((name) => !existsSync(rulePath(name)));

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

async function load(name: string): Promise<Readonly<Record<string, unknown>>> {
  const loaded: unknown = await import(pathToFileURL(rulePath(name)).href);
  assert(isObject(loaded), `${name} did not load as a module`);
  return loaded;
}

const targetsOf = (name: string): readonly string[] =>
  relativeTargets(rulePath(name), readFileSync(rulePath(name), 'utf8'));

describe('lint/migrate-run-modules', () => {
  it('[RM-01] [regression] the entry keeps its one runtime export (valid)', async () => {
    const entry = await load(ENTRY_NAME);
    expect(Object.keys(entry).toSorted()).toStrictEqual(ENTRY_EXPORTS);
  });

  it('[RM-02] each of the three modules exports exactly its own runtime names (valid)', async () => {
    expect(missingModules()).toStrictEqual([]);
    for (const [name, exported] of Object.entries(MODULE_EXPORTS)) {
      expect(Object.keys(await load(name)).toSorted(), name).toStrictEqual(exported);
    }
  });

  it('[RM-03] the entry and its three modules stay within 400 lines (exceptional)', () => {
    const full = 'line\n'.repeat(MODULE_LINE_LIMIT);
    expect(lineCount(`${full}line\n`)).toBe(MODULE_LINE_LIMIT + 1);
    expect(lineCount(`${full}line`)).toBe(MODULE_LINE_LIMIT + 1);

    const tooLong = [ENTRY_NAME, ...MODULE_NAMES].filter(
      (name) =>
        existsSync(rulePath(name)) &&
        lineCount(readFileSync(rulePath(name), 'utf8')) > MODULE_LINE_LIMIT,
    );
    expect(tooLong).toStrictEqual([]);
    expect(missingModules()).toStrictEqual([]);
  });

  it('[RM-04] the entry depends on the three modules and none of them points back (invalid)', () => {
    const spelling = join(RULES_DIR, 'migrate-run', 'spelling.ts');
    expect(
      relativeTargets(spelling, "import type { YagniRule } from '../migrate-run.js';"),
    ).toStrictEqual([ENTRY_PATH]);
    expect(missingModules()).toStrictEqual([]);
    for (const name of MODULE_NAMES) {
      expect(targetsOf(name), name).not.toContain(ENTRY_PATH);
    }
    expect(targetsOf(RUN_CALLS_MODULE)).not.toContain(rulePath(PROVIDE_CALLS_MODULE));
    expect(targetsOf(PROVIDE_CALLS_MODULE)).not.toContain(rulePath(RUN_CALLS_MODULE));
    expect(targetsOf(ENTRY_NAME)).toStrictEqual(expect.arrayContaining(MODULE_NAMES.map(rulePath)));
  });
});
