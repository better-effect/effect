import { describe, expect, it } from '@rstest/core';
import { CATALOGUE, rowOf } from '../src/catalogue.ts';
import { isRecord } from '../src/kit/ast.ts';
import { plugin } from '../src/presets.ts';
import { borrowed } from '../src/presets/borrowed.ts';
import { changedHints } from '../src/repo/repo-configs.ts';

const ID = 'consistent-type-assertions';
const ESLINT_ID = `@typescript-eslint/${ID}`;
const NOT_ASSERTED: readonly string[] = ['no-eval', `@typescript-eslint/no-floating-promises`];

const ruleNamesOf = (blocks: readonly unknown[]): readonly string[] =>
  blocks.flatMap((block) => {
    const rules = isRecord(block) ? block['rules'] : undefined;
    return isRecord(rules) ? Object.keys(rules) : [];
  });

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

  it('[CR-5] [regression] borrowed.recommended, borrowed.typed and every user preset hold no entry for the ban', () => {
    const entries = Object.values(plugin.configs).flat();
    expect(entries.length).toBeGreaterThan(0);
    const names = ruleNamesOf(entries);
    expect(names.length).toBeGreaterThan(0);
    expect(names.filter((name) => name.endsWith(ID))).toStrictEqual([]);
    const listed = [...borrowed.recommended, ...borrowed.typed].map((rule) => rule.id);
    expect(listed.length).toBeGreaterThan(0);
    expect(listed.filter((id) => id.endsWith(ID))).toStrictEqual([]);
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
});
