import { describe, expect, it } from '@rstest/core';
import { CATALOGUE, rowOf } from '../src/catalogue.ts';
import { borrowed, configs } from '../src/presets.ts';
import type { FlatConfigEntry, RuleEntry } from '../src/presets.ts';

const ROW_ID = 'naming-convention';
const RULE_ID = '@typescript-eslint/naming-convention';
const TYPE_CHECKED_TIERS = ['recommended-type-checked', 'strict-type-checked'] as const;
const NAMING_OPTIONS: readonly unknown[] = [
  {
    selector: 'default',
    format: null,
    filter: { regex: '^(?:messageId|ruleId)$', match: false },
    custom: { regex: '(?:Json|Url|Http|Sql|Ai|Mcp|Rpc|Sdk|Id)s?(?=[A-Z0-9_]|$)', match: false },
  },
  {
    selector: [
      'classProperty',
      'objectLiteralProperty',
      'typeProperty',
      'parameterProperty',
      'accessor',
    ],
    types: ['boolean'],
    format: null,
    custom: {
      regex: '^is[A-Z]|(?:Json|Url|Http|Sql|Ai|Mcp|Rpc|Sdk|Id)s?(?=[A-Z0-9_]|$)',
      match: false,
    },
  },
  {
    selector: 'typeLike',
    format: ['PascalCase'],
    custom: { regex: '(?:Json|Url|Http|Sql|Ai|Mcp|Rpc|Sdk|Id)s?(?=[A-Z0-9_]|$)', match: false },
  },
  {
    selector: 'function',
    format: ['camelCase'],
    custom: { regex: '(?:Json|Url|Http|Sql|Ai|Mcp|Rpc|Sdk|Id)s?(?=[A-Z0-9_]|$)', match: false },
  },
  {
    selector: [
      'classProperty',
      'objectLiteralProperty',
      'typeProperty',
      'parameterProperty',
      'accessor',
      'classMethod',
      'objectLiteralMethod',
      'typeMethod',
      'enumMember',
    ],
    modifiers: ['requiresQuotes'],
    format: null,
  },
];

function entriesOf(tier: string): readonly FlatConfigEntry[] {
  for (const [name, entries] of Object.entries(configs)) {
    if (name === tier) return entries;
  }
  return [];
}

function typescriptRules(tier: string): Readonly<Record<string, RuleEntry>> {
  const entries = entriesOf(tier).filter((entry) => entry.files !== undefined);
  return entries.at(-1)?.rules ?? {};
}

describe('[borrowed-naming-convention] the PC-062 and PC-063 block is a catalogue row and a typed user-preset rule', () => {
  it('[NCB-1] the catalogue has one built borrowed row naming-convention: kind borrowed, severity error, needs types, fix none, presets of the two type-checked tiers', () => {
    expect(CATALOGUE.filter((row) => row.id === ROW_ID)).toHaveLength(1);
    expect(rowOf(ROW_ID)).toMatchObject({
      kind: 'borrowed',
      status: 'built',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      presets: ['recommended-type-checked', 'strict-type-checked'],
    });
  });

  it('[NCB-2] its found message says what the is prefix is and how to write an initialism, and its fix names toJSON', () => {
    const found = rowOf(ROW_ID)?.messages['found'];
    expect(found?.what ?? '').toMatch(/`is`/);
    expect(found?.what ?? '').toMatch(/initialism/i);
    expect(found?.fix ?? '').toContain('toJSON');
  });

  it('[NCB-5] borrowed.typed holds the rule at error with the options and a note, right before no-unsafe-type-assertion (main #1929 keeps that rule last); each type-checked tier holds it at error and the options in its TypeScript-only entry', () => {
    const ids = borrowed.typed.map((rule) => rule.id);
    const index = ids.indexOf(RULE_ID);
    expect(index).toBeGreaterThanOrEqual(0);
    expect(ids[index + 1]).toBe('@typescript-eslint/no-unsafe-type-assertion');
    const entry = borrowed.typed[index];
    expect(entry).toMatchObject({ id: RULE_ID, level: 'error' });
    expect(entry?.options).toEqual(NAMING_OPTIONS);
    expect((entry?.note ?? '').length).toBeGreaterThan(20);
    for (const tier of TYPE_CHECKED_TIERS) {
      const tierEntry = entriesOf(tier).at(-1);
      expect(tierEntry?.name, tier).toBe(`@better-effect/${tier}/typescript`);
      expect(typescriptRules(tier)[RULE_ID], tier).toEqual(['error', ...NAMING_OPTIONS]);
    }
  });
});
