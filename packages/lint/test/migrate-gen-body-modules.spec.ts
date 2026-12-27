import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { lineCount, relativeTargets } from './support/module-split.ts';

const PACKAGE_DIR = resolve(import.meta.dirname, '..');
const MODULE_DIR = join(PACKAGE_DIR, 'src/rules/migrate-gen');
const ENTRY_NAME = 'body.ts';
const KIT_AST_NAME = '../../kit/ast.ts';
const ENTRY_PATH = join(MODULE_DIR, ENTRY_NAME);
const MODULE_LINE_LIMIT = 400;

const ENTRY_EXPORTS: readonly string[] = [
  'analyzeSite',
  'calledText',
  'collect',
  'inlinePositionOk',
  'nameOf',
  'positionOk',
  'topYields',
];

const MODULE_EXPORTS: Readonly<Record<string, readonly string[]>> = {
  'body-env.ts': [],
  'yield-shapes.ts': [
    'FUNCTIONS',
    'inlinePositionOk',
    'isYield',
    'positionOk',
    'serviceMember',
    'serviceOperand',
  ],
  'body-walk.ts': ['collect', 'topYields'],
  'operand-text.ts': ['calledText', 'inlineOpSpec'],
  'body-locals.ts': ['CONTEXT_NAMES', 'bodyLocals', 'capitalised'],
  'body-renderer.ts': ['Renderer'],
};
const MODULE_NAMES = Object.keys(MODULE_EXPORTS);

const PASSED_ON: Readonly<Record<string, readonly string[]>> = {
  'yield-shapes.ts': ['inlinePositionOk', 'positionOk'],
  'body-walk.ts': ['collect', 'topYields'],
  'operand-text.ts': ['calledText'],
};

type Targets = (file: string) => readonly string[];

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

function fileTargets(file: string): readonly string[] {
  return existsSync(file) ? relativeTargets(file, readFileSync(file, 'utf8')) : [];
}

function reachable(start: string, targetsOf: Targets): ReadonlySet<string> {
  const seen = new Set<string>();
  const pending = [...targetsOf(start)];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (seen.has(next)) continue;
    seen.add(next);
    pending.push(...targetsOf(next));
  }
  return seen;
}

describe('lint/migrate-gen-body-modules', () => {
  it('[GB-01] [regression] the entry keeps its seven runtime exports (valid)', async () => {
    const entry = await load(ENTRY_NAME);
    expect(Object.keys(entry).toSorted()).toStrictEqual([...ENTRY_EXPORTS].toSorted());
  });

  it('[GB-02] each module exports its own names and the entry passes them on (valid)', async () => {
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
    const kit = await load(KIT_AST_NAME);
    expect(kit['identifierName']).toBeDefined();
    expect(entry['nameOf']).toBe(kit['identifierName']);
  });

  it('[GB-03] each file of the folder stays within 400 lines, a last line without a newline counted (exceptional)', () => {
    expect(lineCount(`${'line\n'.repeat(MODULE_LINE_LIMIT)}line`)).toBe(MODULE_LINE_LIMIT + 1);
    const files = readdirSync(MODULE_DIR).filter((name) => name.endsWith('.ts'));
    expect(files).toContain(ENTRY_NAME);
    const tooLong = files.filter(
      (name) => lineCount(readFileSync(modulePath(name), 'utf8')) > MODULE_LINE_LIMIT,
    );
    expect(tooLong).toStrictEqual([]);
  });

  it('[GB-04] no module behind the entry depends on it or on itself, through any local module (invalid)', () => {
    expect(
      relativeTargets(modulePath('spelling.ts'), "import type { Analysis } from './body.js';"),
    ).toStrictEqual([ENTRY_PATH]);
    const graph: Readonly<Record<string, readonly string[]>> = {
      new: ['existing'],
      existing: ['new'],
      other: ['existing'],
    };
    const fixed: Targets = (file) => graph[file] ?? [];
    expect(reachable('new', fixed).has('new')).toBe(true);
    expect(reachable('other', fixed).has('other')).toBe(false);

    expect(missingModules()).toStrictEqual([]);
    const missingTargets = MODULE_NAMES.flatMap((name) =>
      fileTargets(modulePath(name))
        .filter((target) => !existsSync(target))
        .map((target) => `${name} -> ${target}`),
    );
    expect(missingTargets).toStrictEqual([]);
    for (const name of MODULE_NAMES) {
      const file = modulePath(name);
      expect(fileTargets(file), name).not.toContain(ENTRY_PATH);
      const back = reachable(file, fileTargets);
      expect(back.has(file), `${name} returns to itself`).toBe(false);
      expect(back.has(ENTRY_PATH), `${name} reaches the entry`).toBe(false);
    }
  });
});
