import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE, rowOf } from '../src/catalogue.ts';
import { isRecord } from '../src/kit/ast.ts';
import { borrowed, plugin } from '../src/presets.ts';
import { changedHints, gateBlocks } from '../src/repo/repo-configs.ts';

const ID = 'consistent-type-assertions';
const ESLINT_ID = `@typescript-eslint/${ID}`;
const NEVER = { assertionStyle: 'never' };
const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
const OXLINT_PRESETS = path.join(PACKAGE_ROOT, 'presets/oxlint');
const OXLINTRC = '.oxlintrc.json';
const ROOT_CONFIGS: readonly string[] = ['eslint.config.ts', 'rslint.config.ts'];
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

  it('[CR-2] its found message says what is wrong and names a type guard, satisfies and a type annotation', () => {
    const { what, fix } = foundOf(ID);
    expect(what).not.toBe('');
    expect(fix).toMatch(/type guard/);
    expect(fix).toMatch(/satisfies/);
    expect(fix).toMatch(/type annotation/);
    expect(fix).toMatch(/as const/);
  });

  it('[CR-3] its internal is one changed setting at error with the option assertionStyle never', () => {
    expect(settingsOf(rowOf(ID))).toEqual([{ gate: 'changed', level: 'error', options: [NEVER] }]);
  });

  it('[CR-4] [regression] the root configs of the three hosts and the shipped oxlint presets hold no entry for the ban', async () => {
    for (const file of ROOT_CONFIGS) {
      const names = ruleNamesOf(await loadRootConfig(file));
      expect(names.length, file).toBeGreaterThan(0);
      expect(
        names.filter((name) => name.endsWith(ID)),
        file,
      ).toEqual([]);
    }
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

  it('[CR-7] the changed blocks of ESLint carry the ban under its ESLint spelling with its option', () => {
    const blocks = gateBlocks('eslint', 'changed', []);
    expect(entryOf(blocks, ESLINT_ID)).toEqual(['error', NEVER]);
    expect(ruleNamesOf(blocks).filter((name) => name.endsWith(ID))).toEqual([ESLINT_ID]);
  });
});
