import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { lineCount, relativeTargets } from './support/module-split.ts';

const PACKAGE_DIR = resolve(import.meta.dirname, '..');
const MODULE_DIR = join(PACKAGE_DIR, 'src/rules/migrate-time');
const ENTRY_NAME = 'clock.ts';
const ENTRY_PATH = join(MODULE_DIR, ENTRY_NAME);
/** The entry and every module beside it that belongs to the clock. */
const FILE_PREFIX = 'clock';
const MODULE_LINE_LIMIT = 400;

const LAYER_EXPORTS: readonly string[] = [
  'FAKE_CLOCK_NAME',
  'clockEffectLayerPlan',
  'clockLayerPlan',
  'isClockEffectLayerCall',
  'isClockEffectLayerPart',
  'isClockLayerCall',
  'isTestClockLayerCall',
  'singleFakeClockName',
  'testClockLayerPlan',
];
const USE_EXPORTS: readonly string[] = ['isMoverCall', 'planMovers', 'provideClockPlan'];
const ENTRY_EXPORTS: readonly string[] = [...LAYER_EXPORTS, ...USE_EXPORTS];

/** The modules behind the entry and their runtime exports. */
const MODULE_EXPORTS: Readonly<Record<string, readonly string[]>> = {
  'clock-context.ts': ['argumentsOf', 'textOf'],
  'clock-layer.ts': LAYER_EXPORTS,
  'clock-use.ts': USE_EXPORTS,
};
const MODULE_NAMES = Object.keys(MODULE_EXPORTS);
/** The modules whose names the entry passes on. */
const PASSED_ON: readonly string[] = ['clock-layer.ts', 'clock-use.ts'];

/** Modules that depend on the entry and on nothing else, one spelling each. */
const ENTRY_SPELLINGS: ReadonlyArray<readonly [string, string]> = [
  ['a type import of ./clock.js', "import type { ClockContext } from './clock.js';"],
  ['a type import of ./clock.ts', "import type { ClockContext } from './clock.ts';"],
  ['a value import', "import { planMovers } from './clock.js';"],
  ['a re-export', "export { planMovers } from './clock.js';"],
  ['a type re-export', "export type { ClockContext } from './clock.js';"],
  ['a dynamic import', "export const load = () => import('./clock.js');"],
  ['a dynamic import of a template literal', 'export const load = () => import(`./clock.js`);'],
  [
    'a dynamic import with an angle-bracket assertion',
    "export const load = () => import(<string>'./clock.js');",
  ],
  ['a dynamic import with a non-null mark', "export const load = () => import('./clock.js'!);"],
  [
    'a dynamic import with parentheses and casts',
    "export const load = () => import(('./clock.js' satisfies string) as string);",
  ],
  [
    'a dynamic import with a non-null mark on parentheses',
    "export const load = () => import(('./clock.js')!);",
  ],
  ['a namespace re-export', "export * as clock from './clock.js';"],
  ['a type namespace re-export', "export type * as clock from './clock.js';"],
  ['an import type', "export type Context = import('./clock.js').ClockContext;"],
];

const modulePath = (name: string): string => join(MODULE_DIR, name);

const missingModules = (): readonly string[] =>
  MODULE_NAMES.filter((name) => !existsSync(modulePath(name)));

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

/** Loads one module by a computed path, so the spec compiles before the module exists. */
async function load(name: string): Promise<Readonly<Record<string, unknown>>> {
  const loaded: unknown = await import(pathToFileURL(modulePath(name)).href);
  if (!isObject(loaded)) throw new Error(`${name} did not load as a module`);
  return loaded;
}

describe('lint/migrate-time-clock-modules', () => {
  it('[CK-01] [regression] the entry keeps its twelve runtime exports (valid)', async () => {
    const entry = await load(ENTRY_NAME);
    expect(Object.keys(entry).sort()).toStrictEqual([...ENTRY_EXPORTS].sort());
  });

  it('[CK-02] each module exports its own names and the entry passes them on (valid)', async () => {
    expect(missingModules()).toStrictEqual([]);
    const entry = await load(ENTRY_NAME);
    for (const [name, exported] of Object.entries(MODULE_EXPORTS)) {
      const loaded = await load(name);
      expect(Object.keys(loaded).sort(), name).toStrictEqual([...exported].sort());
      if (!PASSED_ON.includes(name)) continue;
      for (const passed of exported) {
        expect(entry[passed], passed).toBeDefined();
        expect(entry[passed], passed).toBe(loaded[passed]);
      }
    }
  });

  it('[CK-03] each clock file stays within 400 lines, a last line without a newline counted (exceptional)', () => {
    const full = 'line\n'.repeat(MODULE_LINE_LIMIT);
    expect(lineCount(`${full}line\n`)).toBe(MODULE_LINE_LIMIT + 1);
    expect(lineCount(`${full}line`)).toBe(MODULE_LINE_LIMIT + 1);
    expect(lineCount(full)).toBe(MODULE_LINE_LIMIT);
    expect(lineCount('')).toBe(0);

    const files = readdirSync(MODULE_DIR).filter(
      (name) => name.startsWith(FILE_PREFIX) && name.endsWith('.ts'),
    );
    expect(files).toContain(ENTRY_NAME);
    const tooLong = files.filter(
      (name) => lineCount(readFileSync(modulePath(name), 'utf8')) > MODULE_LINE_LIMIT,
    );
    expect(tooLong).toStrictEqual([]);
  });

  it('[CK-04] no module behind the entry depends on it, however the specifier is spelled (invalid)', () => {
    for (const [spelling, text] of ENTRY_SPELLINGS) {
      expect(relativeTargets(modulePath('spelling.ts'), text), spelling).toStrictEqual([
        ENTRY_PATH,
      ]);
    }
    expect(missingModules()).toStrictEqual([]);
    for (const name of MODULE_NAMES) {
      const file = modulePath(name);
      expect(relativeTargets(file, readFileSync(file, 'utf8')), name).not.toContain(ENTRY_PATH);
    }
  });
});
