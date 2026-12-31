import path from 'node:path';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import { CATALOGUE, rowOf } from '../src/catalogue.ts';
import { NAMING_OPTIONS as ACTUAL_NAMING_OPTIONS } from '../src/catalogue/rows/naming.ts';
import { configs } from '../src/presets.ts';
import type { FlatConfigEntry, RuleEntry } from '../src/presets.ts';
import { borrowed } from '../src/presets/borrowed.ts';

const ROW_ID = 'naming-convention';
const RULE_ID = '@typescript-eslint/naming-convention';
const TYPE_CHECKED_TIERS = ['recommended-type-checked', 'strict-type-checked'] as const;
const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const FIXTURE_FILE = 'packages/lint/test/fixtures/typed/file.ts';
const FIXTURE_TEXT = [
  "export class Shape { isOpen = true; closed = false; userId = ''; userID = ''; messageId = ''; ruleId = ''; \"Content-Id\" = ''; }",
  'export function toJson(): void {}',
  'export function toJSON(): void {}',
  'export function isRedacted(x: unknown): boolean { return x === 1; }',
  'export type JsonValue = string;',
  'export type urlPattern = string;',
  'export type HTTPStatus = number;',
  'export class AIFailure extends Error {}',
  'export const DEFAULT_ID = 1;',
  'export const jsonSchema = 2;',
  'export interface IdSource {}',
  'export const cryptoIds = 1;',
  'export function fakeIds(): void {}',
  'export interface FakeIdsOptions {}',
  '',
].join('\n');
const NAME_IN_MESSAGE = /name `([^`]+)`/;
const EXPECTED_NAMES = ['isOpen', 'toJson', 'JsonValue', 'urlPattern'];
const ID_WORD_NAMES = ['userId', 'IdSource', 'cryptoIds', 'fakeIds', 'FakeIdsOptions'];
const NEVER_REPORTED = [
  'closed',
  'userID',
  'toJSON',
  'jsonSchema',
  'isRedacted',
  'messageId',
  'ruleId',
  'Content-Id',
  'HTTPStatus',
  'AIFailure',
  'DEFAULT_ID',
  ...ID_WORD_NAMES,
];
const NAMING_OPTIONS: readonly unknown[] = [
  {
    selector: 'default',
    format: null,
    custom: { regex: '(?:Json|Url|Http|Sql|Ai|Mcp|Rpc|Sdk)s?(?=[A-Z0-9_]|$)', match: false },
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
      regex: '^is[A-Z]|(?:Json|Url|Http|Sql|Ai|Mcp|Rpc|Sdk)s?(?=[A-Z0-9_]|$)',
      match: false,
    },
  },
  {
    selector: 'typeLike',
    format: ['PascalCase'],
    custom: { regex: '(?:Json|Url|Http|Sql|Ai|Mcp|Rpc|Sdk)s?(?=[A-Z0-9_]|$)', match: false },
  },
  {
    selector: 'function',
    format: ['camelCase'],
    custom: { regex: '(?:Json|Url|Http|Sql|Ai|Mcp|Rpc|Sdk)s?(?=[A-Z0-9_]|$)', match: false },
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
  let reported: readonly string[] = [];

  beforeAll(async () => {
    const eslint = new ESLint({ cwd: REPO_ROOT });
    const results = await eslint.lintText(FIXTURE_TEXT, { filePath: FIXTURE_FILE });
    reported = results
      .flatMap((result) => result.messages)
      .filter((message) => message.ruleId === RULE_ID)
      .map((message) => NAME_IN_MESSAGE.exec(message.message)?.[1])
      .filter((name): name is string => name !== undefined);
  });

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

  it('[NCB-3] the naming row uses the expected initialism options [DL-513]', () => {
    expect(ACTUAL_NAMING_OPTIONS).toStrictEqual(NAMING_OPTIONS);
  });

  it('[NCB-4] the default naming option has no filter [DL-513]', () => {
    const defaultOption = ACTUAL_NAMING_OPTIONS[0];
    expect(defaultOption).not.toHaveProperty('filter');
  });

  it('[NCB-10] the found message of the row uses Url and baseURL as initialism examples [DL-513]', () => {
    const found = rowOf(ROW_ID)?.messages['found'];
    expect(found?.what ?? '').toContain('`Url`');
    expect(found?.fix ?? '').toContain('`baseURL`');
  });

  it('[NCB-16] the note of the preset rule gives baseURL and not userID as its initialism example [DL-513]', () => {
    const note = borrowed.typed.find((rule) => rule.id === RULE_ID)?.note ?? '';
    expect(note).toContain('`baseURL`');
    expect(note).not.toContain('`userID`');
  });

  it('[NCB-5] borrowed.typed holds the rule at error with the options and a note, right before no-unsafe-type-assertion (main #1929 keeps that rule last); each type-checked tier holds it at error and the options in its TypeScript-only entry', () => {
    const ids = borrowed.typed.map((rule) => rule.id);
    const index = ids.indexOf(RULE_ID);
    expect(index).toBeGreaterThanOrEqual(0);
    expect(ids[index + 1]).toBe('@typescript-eslint/no-unsafe-type-assertion');
    const entry = borrowed.typed[index];
    expect(entry).toMatchObject({ id: RULE_ID, level: 'error' });
    expect(entry?.options).toStrictEqual(NAMING_OPTIONS);
    expect((entry?.note ?? '').length).toBeGreaterThan(20);
    for (const tier of TYPE_CHECKED_TIERS) {
      const tierEntry = entriesOf(tier).at(-1);
      expect(tierEntry?.name, tier).toBe(`@better-effect/${tier}/typescript`);
      expect(typescriptRules(tier)[RULE_ID], tier).toStrictEqual(['error', ...NAMING_OPTIONS]);
    }
  });

  it('[NCB-7] ESLint with the repo config reports the boolean property without is, toJson, JsonValue and urlPattern, but not userId [DL-513]', () => {
    expect(reported).toStrictEqual(EXPECTED_NAMES);
  });

  it('[NCB-8] the same run reports none of the valid names in the fixture, including the Id words [DL-513]', () => {
    expect(reported.length).toBeGreaterThan(0);
    for (const name of NEVER_REPORTED) expect(reported, name).not.toContain(name);
  });

  it('[NCB-9] Id is a word: none of userId, IdSource, cryptoIds, fakeIds and FakeIdsOptions is reported (valid) [DL-513]', () => {
    expect(reported.length).toBeGreaterThan(0);
    for (const name of ID_WORD_NAMES) expect(reported, name).not.toContain(name);
  });
});
