import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE, rowOf } from '../src/catalogue.ts';
import { isRecord } from '../src/kit/ast.ts';
import { borrowed, plugin } from '../src/presets.ts';
import { changedHints, gateBlocks as scopedGateBlocks } from '../src/repo/repo-configs.ts';
import type { InternalGate, LintHost } from '../src/repo/rule-blocks.ts';
import { FIXTURE_SCOPES } from './support/fixture-scopes.ts';

const gateBlocks = (host: LintHost, gate: InternalGate, extra: readonly never[]) =>
  scopedGateBlocks(host, gate, extra, FIXTURE_SCOPES);
import { effectiveRules } from './support/effective-rules.ts';

const ID = 'consistent-type-assertions';
const ESLINT_ID = `@typescript-eslint/${ID}`;
const NEVER = { assertionStyle: 'never' };
const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
const OXLINT_PRESETS = path.join(PACKAGE_ROOT, 'presets/oxlint');
const OXLINTRC = '.oxlintrc.json';
const ASSERTED_FILES: readonly string[] = [
  'packages/core/src/a.ts',
  'packages/core/test/a.spec.ts',
  'tools/scripts/a.ts',
  'packages/kernel/src/a.ts',
  'tools/lint-fixtures/clean/a.ts',
  'packages/lint/test/fixtures/typed/a.ts',
];
const NOT_ASSERTED: readonly string[] = ['no-eval', `@typescript-eslint/no-floating-promises`];

type Blocks = ReturnType<typeof gateBlocks>;

const fieldOf = (found: object | undefined, key: string): unknown =>
  found === undefined ? undefined : Reflect.get(found, key);

const settingsOf = (found: object | undefined): readonly unknown[] => {
  const value = fieldOf(found, 'internal');
  if (!Array.isArray(value)) {
    return [];
  }
  const list: readonly unknown[] = value;
  return list;
};

const listOf = (value: unknown): readonly unknown[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const list: readonly unknown[] = value;
  return list;
};

const ruleNamesOf = (blocks: readonly unknown[]): readonly string[] =>
  blocks.flatMap((block) => {
    const rules = isRecord(block) ? block['rules'] : undefined;
    return isRecord(rules) ? Object.keys(rules) : [];
  });

const entryOf = (blocks: Blocks, name: string): unknown =>
  blocks.map((block) => block.rules[name]).findLast((entry) => entry !== undefined);

const loadRootConfig = async (file: string): Promise<readonly unknown[]> => {
  const loaded: unknown = await import(pathToFileURL(path.join(REPO_ROOT, file)).href);
  return listOf(isRecord(loaded) ? loaded['default'] : undefined);
};

const foundOf = (id: string): { readonly what: string; readonly fix: string } => ({
  what: rowOf(id)?.messages['found']?.what ?? '',
  fix: rowOf(id)?.messages['found']?.fix ?? '',
});

describe('[borrowed-type-assertions] the as ban is a catalogue row', () => {
  it('[CR-1] the catalogue has one built borrowed row for the ban with severity error, needs syntax, fix none and no user preset', () => {
    expect(CATALOGUE.filter((row) => row.id === ID)).toHaveLength(1);
    expect(rowOf(ID)).toMatchObject({
      id: ID,
      kind: 'borrowed',
      status: 'built',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      presets: [],
    });
  });

  it('[CR-2] its found message says what is wrong and names a type guard and as const', () => {
    const { what, fix } = foundOf(ID);
    expect(what).not.toBe('');
    expect(fix).toMatch(/type guard/);
    expect(fix).toMatch(/as const/);
  });

  it('[CR-3] its internal is one root setting at error on every TypeScript file with the option assertionStyle never and no changed setting', () => {
    expect(settingsOf(rowOf(ID))).toEqual([
      { gate: 'root', level: 'error', files: ['ts'], options: [NEVER] },
    ]);
  });

  it('[CR-4] [regression] the generated oxlint config and the shipped oxlint presets hold no entry for the ban', () => {
    const oxlintFiles = [
      path.join(REPO_ROOT, OXLINTRC),
      ...readdirSync(OXLINT_PRESETS)
        .filter((name) => name.endsWith('.json'))
        .map((name) => path.join(OXLINT_PRESETS, name)),
    ];
    expect(oxlintFiles.length).toBeGreaterThan(1);
    for (const file of oxlintFiles) {
      expect(readFileSync(file, 'utf8'), file).not.toContain(ID);
    }
  });

  it('[CR-5] [regression] borrowed.recommended, borrowed.typed and every user preset hold no entry for the ban', () => {
    const entries = Object.values(plugin.configs).flat();
    expect(entries.length).toBeGreaterThan(0);
    const names = ruleNamesOf(entries);
    expect(names.length).toBeGreaterThan(0);
    expect(names.filter((name) => name.endsWith(ID))).toEqual([]);
    const listed = [...borrowed.recommended, ...borrowed.typed].map((rule) => rule.id);
    expect(listed.length).toBeGreaterThan(0);
    expect(listed.filter((id) => id.endsWith(ID))).toEqual([]);
    expect(ruleNamesOf([{ rules: { [ESLINT_ID]: 'error' } }])).toContain(ESLINT_ID);
  });

  it('[CR-6] changedHints maps the ESLint spelling to the fix sentence and has no key for a borrowed row with user presets', () => {
    const hints = changedHints();
    expect(hints[ESLINT_ID]).toBe(foundOf(ID).fix);
    for (const id of NOT_ASSERTED) {
      expect(hints[id], id).toBeUndefined();
    }
    const internalOnly = CATALOGUE.filter(
      (row) =>
        row.kind === 'borrowed' && row.presets.length === 0 && row.messages['found'] !== undefined,
    ).map((row) => row.messages['found']?.fix);
    for (const sentence of Object.values(hints)) {
      expect(internalOnly).toContain(sentence);
    }
  });

  it('[CR-7] the root blocks of ESLint carry the ban once under its ESLint spelling with its option, and the changed blocks carry none', () => {
    const root = gateBlocks('eslint', 'root', []);
    expect(entryOf(root, ESLINT_ID)).toEqual(['error', NEVER]);
    expect(ruleNamesOf(root).filter((name) => name.endsWith(ID))).toEqual([ESLINT_ID]);
    expect(
      ruleNamesOf(gateBlocks('eslint', 'changed', [])).filter((name) => name.endsWith(ID)),
    ).toEqual([]);
  });

  it('[CR-8] eslint.config.ts holds the ban once, at error with its option, after the generated repo blocks load', async () => {
    const blocks = await loadRootConfig('eslint.config.ts');
    expect(blocks.length).toBeGreaterThan(0);
    expect(ruleNamesOf(blocks).filter((name) => name.endsWith(ID))).toEqual([ESLINT_ID]);
    const entries = blocks.flatMap((block) => {
      const rules = isRecord(block) ? block['rules'] : undefined;
      return isRecord(rules) && rules[ESLINT_ID] !== undefined ? [rules[ESLINT_ID]] : [];
    });
    expect(entries).toEqual([['error', NEVER]]);
  });

  it('[CR-9] the ESLint host holds the ban at error with its option on a source file, a spec, a tool script, a kernel file and a clean fixture, and the oxlint host holds no entry', async () => {
    for (const file of ASSERTED_FILES) {
      expect((await effectiveRules('eslint', file))[ESLINT_ID], file).toEqual(['error', NEVER]);
      const oxlint = await effectiveRules('oxlint', file);
      expect(
        Object.keys(oxlint).filter((name) => name.endsWith(ID)),
        file,
      ).toEqual([]);
    }
  });
});
