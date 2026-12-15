import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import { CATALOGUE, rowOf } from '../src/catalogue.ts';
import { borrowed, configs, renderOxlintPreset } from '../src/presets.ts';
import type { FlatConfigEntry, RuleEntry } from '../src/presets.ts';
import { gateBlocks } from '../src/repo/repo-configs.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
const ROW_ID = 'naming-convention';
const RULE_ID = '@typescript-eslint/naming-convention';
const TYPESCRIPT_FILES = ['**/*.ts'];
const TYPE_CHECKED_TIERS = ['recommended-type-checked', 'strict-type-checked'] as const;
const OTHER_TIERS = ['recommended', 'strict', 'migrate-from-effect', 'adopt'] as const;
const OXLINT_PRESET_DIR = path.join(PACKAGE_ROOT, 'presets/oxlint');
const OXLINT_RC = path.join(REPO_ROOT, '.oxlintrc.json');
const FIXTURE_FILE = 'packages/lint/test/fixtures/typed/file.ts';
const FIXTURE_TEXT = [
  'export interface Shape { isOpen: boolean; closed: boolean; userId: string; userID: string; messageId: string; ruleId: string; "Content-Id": string; }',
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

function ruleNamesOf(blocks: ReturnType<typeof gateBlocks>): readonly string[] {
  return blocks.flatMap((block) => Object.keys(block.rules));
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

  it('[NCB-3] its internal settings hold one root error setting for the TypeScript files with the exact options, and no changed setting', () => {
    const settings = rowOf(ROW_ID)?.internal ?? [];
    expect(settings[0]).toMatchObject({ gate: 'root', level: 'error', files: TYPESCRIPT_FILES });
    expect(settings[0]?.options).toEqual(NAMING_OPTIONS);
    expect(settings.filter((setting) => setting.gate === 'changed')).toHaveLength(0);
  });

  it('[NCB-4] the root ESLint blocks carry the rule in two blocks under its ESLint spelling, at error with the options on the TypeScript files and at off on the debt files; the changed ESLint blocks and the oxlint root blocks carry no entry for it', () => {
    const root = gateBlocks('eslint', 'root', []);
    const named = root.filter((block) => Object.keys(block.rules).includes(RULE_ID));
    expect(named).toHaveLength(2);
    const errorBlock = named.find((block) => block.rules[RULE_ID] !== 'off');
    const offBlock = named.find((block) => block.rules[RULE_ID] === 'off');
    const offSetting = (rowOf(ROW_ID)?.internal ?? []).find(
      (setting) => setting.gate === 'root' && setting.level === 'off',
    );
    expect(errorBlock?.files).toEqual(TYPESCRIPT_FILES);
    expect(errorBlock?.rules[RULE_ID]).toEqual(['error', ...NAMING_OPTIONS]);
    expect(offSetting?.files?.length).toBeGreaterThan(0);
    expect(offBlock?.files).toEqual(offSetting?.files);
    expect(offBlock?.rules[RULE_ID]).toBe('off');
    expect(ruleNamesOf(root).filter((name) => name.endsWith('naming-convention'))).toHaveLength(2);
    expect(
      ruleNamesOf(gateBlocks('eslint', 'changed', [])).filter((name) =>
        name.endsWith('naming-convention'),
      ),
    ).toStrictEqual([]);
    expect(
      ruleNamesOf(gateBlocks('oxlint', 'root', [])).filter((name) =>
        name.endsWith('naming-convention'),
      ),
    ).toStrictEqual([]);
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

  it('[NCB-5][regression] the untyped tiers, both oxlint renders, the oxlint JSON presets and the repo .oxlintrc.json name no naming-convention entry', () => {
    for (const tier of OTHER_TIERS) {
      const keys = entriesOf(tier).flatMap((entry) => Object.keys(entry.rules));
      expect(
        keys.filter((key) => key.endsWith('naming-convention')),
        tier,
      ).toStrictEqual([]);
    }
    const oxlintTexts = [
      renderOxlintPreset('recommended'),
      renderOxlintPreset('migrate-from-effect'),
      ...readdirSync(OXLINT_PRESET_DIR)
        .filter((name) => name.endsWith('.json'))
        .map((name) => readFileSync(path.join(OXLINT_PRESET_DIR, name), 'utf8')),
      readFileSync(OXLINT_RC, 'utf8'),
    ];
    for (const text of oxlintTexts) {
      expect(text).not.toMatch(/naming-convention"\s*:/);
    }
  });

  it('[NCB-6] the row has exactly one rootOff setting, its reason names #3138, and each listed path is an existing TypeScript file', () => {
    const offs = (rowOf(ROW_ID)?.internal ?? []).filter(
      (setting) => setting.gate === 'root' && setting.level === 'off',
    );
    expect(offs).toHaveLength(1);
    expect(offs[0]?.reason ?? '').toContain('#3138');
    const files = offs[0]?.files ?? [];
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(file.endsWith('.ts'), file).toBe(true);
      expect(existsSync(path.join(REPO_ROOT, file)), file).toBe(true);
    }
  });

  it('[NCB-7] ESLint with the repo config reports exactly the boolean property without is, the function toJson, the type JsonValue and the type urlPattern (invalid: userId is valid, Id is a word)', () => {
    expect(reported).toStrictEqual(EXPECTED_NAMES);
  });

  it('[NCB-8] the same run reports none of closed, userID, toJSON, jsonSchema, isRedacted, messageId, ruleId, Content-Id, HTTPStatus, AIFailure, DEFAULT_ID, userId, IdSource, cryptoIds, fakeIds and FakeIdsOptions (invalid: a boolean with a prefix is caught, the rest are valid)', () => {
    expect(reported.length).toBeGreaterThan(0);
    for (const name of NEVER_REPORTED) {
      expect(reported, name).not.toContain(name);
    }
  });

  it('[NCB-9] Id is a word: none of userId, IdSource, cryptoIds, fakeIds and FakeIdsOptions is reported (valid) [DL-513]', () => {
    expect(reported.length).toBeGreaterThan(0);
    for (const name of ID_WORD_NAMES) {
      expect(reported, name).not.toContain(name);
    }
  });
});
