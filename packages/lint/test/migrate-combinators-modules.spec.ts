import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { lineCount, moduleTargets } from './support/module-split.ts';
import type { ModuleTarget } from './support/module-split.ts';

const RULES_DIR = resolve(import.meta.dirname, '../src/rules');
const FOLDER_NAME = 'migrate-combinators';
const MODULE_DIR = join(RULES_DIR, FOLDER_NAME);
const ENTRY_NAME = `${FOLDER_NAME}/suggest.ts`;
const ENTRY_PATH = join(RULES_DIR, ENTRY_NAME);
const PROBE_PATH = join(MODULE_DIR, 'probe.ts');
const DIRECTORY_SPECIFIER = `../${FOLDER_NAME}/`;
const MODULE_LINE_LIMIT = 400;

const ENTRY_EXPORTS: readonly string[] = [
  'callSpecOf',
  'effectFormOf',
  'failureTypeOf',
  'newClassOf',
  'opBlock',
  'queryOf',
  'renamed',
  'textOf',
];

const MODULE_EXPORTS: Readonly<Record<string, readonly string[]>> = {
  [`${FOLDER_NAME}/combinator-keys.ts`]: [
    'COMBINATORS',
    'EFFECT_CATCH_TAG',
    'EFFECT_FOR_EACH',
    'EFFECT_PRESERVING',
    'RECOVERING',
    'SPEC_PRESERVING',
    'SPEC_UNKNOWN',
    'effectFormOf',
  ],
  [`${FOLDER_NAME}/query-parts.ts`]: [
    'isMapMember',
    'literalKeyText',
    'migratedOpQuery',
    'opQuery',
    'opText',
    'providedKeys',
    'quoted',
    'typeQuery',
  ],
  [`${FOLDER_NAME}/query.ts`]: ['innerQuery', 'readQuery', 'recoveredParts'],
  [`${FOLDER_NAME}/call-spec.ts`]: ['callSpecOf', 'queryOf'],
  [`${FOLDER_NAME}/failure-type.ts`]: ['failureTypeOf', 'newClassOf'],
  [`${FOLDER_NAME}/source-text.ts`]: ['opBlock', 'renamed', 'textOf'],
};
const MODULE_NAMES = Object.keys(MODULE_EXPORTS);

type TargetsOf = (file: string) => readonly string[];
type Loaded = Readonly<Record<string, unknown>>;

const rulePath = (name: string): string => join(RULES_DIR, name);

const missingModules = (): readonly string[] =>
  MODULE_NAMES.filter((name) => !existsSync(rulePath(name)));

function isObject(value: unknown): value is Loaded {
  return typeof value === 'object' && value !== null;
}

async function load(name: string): Promise<Loaded> {
  const loaded: unknown = await import(pathToFileURL(rulePath(name)).href);
  assert(isObject(loaded), `${name} did not load as a module`);
  return loaded;
}

const resolvedFiles = (targets: readonly ModuleTarget[]): readonly string[] =>
  targets.flatMap((target) => (target.resolved === undefined ? [] : [target.resolved]));

const targetsIn = (file: string): readonly ModuleTarget[] =>
  moduleTargets(file, readFileSync(file, 'utf8'));

const fileTargets: TargetsOf = (file) => (existsSync(file) ? resolvedFiles(targetsIn(file)) : []);

const unresolvedEdges = (file: string, targets: readonly ModuleTarget[]): readonly string[] =>
  targets
    .filter((target) => target.resolved === undefined)
    .map((target) => `${relative(RULES_DIR, file)} -> ${target.specifier} (unresolved)`);

function reachable(start: string, targetsOf: TargetsOf): ReadonlySet<string> {
  const seen = new Set<string>();
  const pending = [...targetsOf(start)];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (seen.has(next)) continue;
    seen.add(next);
    pending.push(...targetsOf(next));
  }
  return seen;
}

const graphTargets =
  (graph: Readonly<Record<string, readonly string[]>>): TargetsOf =>
  (file) =>
    graph[file] ?? [];

function expectWorkingReaders(): void {
  expect(moduleTargets(PROBE_PATH, "import type { CallSpec } from './suggest.js';")).toStrictEqual([
    { specifier: './suggest.js', resolved: ENTRY_PATH },
  ]);
  const directory = moduleTargets(PROBE_PATH, `void import('${DIRECTORY_SPECIFIER}');`);
  expect(directory).toStrictEqual([{ specifier: DIRECTORY_SPECIFIER, resolved: undefined }]);
  expect(unresolvedEdges(PROBE_PATH, directory)).toStrictEqual([
    `${FOLDER_NAME}/probe.ts -> ${DIRECTORY_SPECIFIER} (unresolved)`,
  ]);
  const cycle = graphTargets({
    'call-spec': ['bodies'],
    bodies: ['suggest'],
    suggest: ['call-spec'],
  });
  expect(reachable('call-spec', cycle).has('call-spec')).toBe(true);
  const chain = graphTargets({ bodies: ['suggest'], suggest: [] });
  expect(reachable('bodies', chain).has('bodies')).toBe(false);
}

describe('lint/migrate-combinators-modules', () => {
  it('[SM-01] [regression] the entry keeps its eight runtime exports', async () => {
    expect(Object.keys(await load(ENTRY_NAME)).toSorted()).toStrictEqual(
      [...ENTRY_EXPORTS].toSorted(),
    );
  });

  it('[SM-02] each module exports its own names and the entry passes the same values on', async () => {
    expect(missingModules()).toStrictEqual([]);
    const entry = await load(ENTRY_NAME);
    const passedOn: string[] = [];
    for (const [name, exported] of Object.entries(MODULE_EXPORTS)) {
      const loaded = await load(name);
      expect(Object.keys(loaded).toSorted(), name).toStrictEqual([...exported].toSorted());
      for (const shared of exported.filter((symbol) => ENTRY_EXPORTS.includes(symbol))) {
        expect(entry[shared], shared).toBe(loaded[shared]);
        passedOn.push(shared);
      }
    }
    expect(passedOn.toSorted()).toStrictEqual([...ENTRY_EXPORTS].toSorted());
  });

  it('[SM-03] each file of the folder stays within 400 lines', () => {
    expect(lineCount(`${'line\n'.repeat(MODULE_LINE_LIMIT)}line`)).toBe(MODULE_LINE_LIMIT + 1);
    const tooLong = readdirSync(MODULE_DIR)
      .filter((file) => file.endsWith('.ts'))
      .filter(
        (file) => lineCount(readFileSync(join(MODULE_DIR, file), 'utf8')) > MODULE_LINE_LIMIT,
      );
    expect(tooLong).toStrictEqual([]);
  });

  it('[SM-04] no module behind the entry depends on it or on itself', () => {
    expectWorkingReaders();
    expect(missingModules()).toStrictEqual([]);
    const files = MODULE_NAMES.map(rulePath);
    expect(files.flatMap((file) => unresolvedEdges(file, targetsIn(file)))).toStrictEqual([]);
    for (const file of files) {
      expect(fileTargets(file), file).not.toContain(ENTRY_PATH);
      const reached = reachable(file, fileTargets);
      expect(reached.has(file), `${file} reaches itself`).toBe(false);
      expect(reached.has(ENTRY_PATH), `${file} reaches the entry`).toBe(false);
    }
  });
});
