import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { lineCount, relativeTargets } from './support/module-split.ts';

const PACKAGE_DIR = resolve(import.meta.dirname, '..');
const MODULE_DIR = join(PACKAGE_DIR, 'src/rules/migrate-error-handling');
const ENTRY_NAME = 'catch-cause.ts';
const ENTRY_PATH = join(MODULE_DIR, ENTRY_NAME);
const FILE_PREFIX = 'catch-cause';
const MODULE_LINE_LIMIT = 400;

const ENTRY_EXPORTS: readonly string[] = [
  'OUTCOME_BASE',
  'planCatchCause',
  'queryOf',
  'returnQueryOf',
];

const MODULE_EXPORTS: Readonly<Record<string, readonly string[]>> = {
  'catch-cause-nodes.ts': [
    'allIdentifierNames',
    'memberOf',
    'ownNodes',
    'queryOf',
    'returnQueryOf',
  ],
  'catch-cause-handler.ts': [
    'OUTCOME_BASE',
    'freshOutcome',
    'guardOf',
    'parseCatch',
    'squashEdits',
  ],
  'catch-cause-settle.ts': ['settleStatements'],
};
const MODULE_NAMES = Object.keys(MODULE_EXPORTS);

const PASSED_ON: Readonly<Record<string, readonly string[]>> = {
  'catch-cause-handler.ts': ['OUTCOME_BASE'],
  'catch-cause-nodes.ts': ['queryOf', 'returnQueryOf'],
};

const modulePath = (name: string): string => join(MODULE_DIR, name);

const missingModules = (): readonly string[] =>
  MODULE_NAMES.filter((name) => !existsSync(modulePath(name)));

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

async function load(name: string): Promise<Readonly<Record<string, unknown>>> {
  const loaded: unknown = await import(pathToFileURL(modulePath(name)).href);
  assert(isObject(loaded), `${name} did not load as a module`);
  return loaded;
}

describe('lint/migrate-error-handling-catch-cause-modules', () => {
  it('[CC-01] [regression] the entry keeps its four runtime exports (valid)', async () => {
    const entry = await load(ENTRY_NAME);
    expect(Object.keys(entry).toSorted()).toStrictEqual([...ENTRY_EXPORTS].toSorted());
  });

  it('[CC-02] each module exports its own names and the entry passes three of them on (valid)', async () => {
    expect(missingModules()).toStrictEqual([]);
    const entry = await load(ENTRY_NAME);
    for (const [name, exported] of Object.entries(MODULE_EXPORTS)) {
      const loaded = await load(name);
      expect(Object.keys(loaded).toSorted(), name).toStrictEqual([...exported].toSorted());
    }
    for (const [name, passed] of Object.entries(PASSED_ON)) {
      const loaded = await load(name);
      for (const exported of passed) {
        expect(entry[exported], `${name} ${exported}`).toBeDefined();
        expect(entry[exported], `${name} ${exported}`).toBe(loaded[exported]);
      }
    }
  });

  it('[CC-03] each catch-cause file stays within 400 lines, a last line without a newline counted (exceptional)', () => {
    const full = 'line\n'.repeat(MODULE_LINE_LIMIT);
    expect(lineCount(`${full}line\n`)).toBe(MODULE_LINE_LIMIT + 1);
    expect(lineCount(`${full}line`)).toBe(MODULE_LINE_LIMIT + 1);

    const files = readdirSync(MODULE_DIR).filter(
      (name) => name.startsWith(FILE_PREFIX) && name.endsWith('.ts'),
    );
    expect(files).toContain(ENTRY_NAME);
    const tooLong = files.filter(
      (name) => lineCount(readFileSync(modulePath(name), 'utf8')) > MODULE_LINE_LIMIT,
    );
    expect(tooLong).toStrictEqual([]);
  });

  it('[ACL-13] catch-cause-handler.ts holds no type assertion except as const (invalid)', () => {
    const text = readFileSync(modulePath('catch-cause-handler.ts'), 'utf8');
    expect(text.match(/\bas (?!const\b)/g)).toBeNull();
    expect('const value = input as unknown as Node;'.match(/\bas (?!const\b)/g)).toHaveLength(2);
    expect('const value = [] as const;'.match(/\bas (?!const\b)/g)).toBeNull();
  });

  it('[CC-04] no module behind the entry depends on it (invalid)', () => {
    expect(
      relativeTargets(
        modulePath('spelling.ts'),
        "import type { CausePlan } from './catch-cause.js';",
      ),
    ).toStrictEqual([ENTRY_PATH]);
    expect(missingModules()).toStrictEqual([]);
    for (const name of MODULE_NAMES) {
      const file = modulePath(name);
      expect(relativeTargets(file, readFileSync(file, 'utf8')), name).not.toContain(ENTRY_PATH);
    }
  });
});
