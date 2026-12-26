import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import { configs, renderOxlintPreset } from '../../../../lint/src/presets.ts';
import type { FlatConfigEntry } from '../../../../lint/src/presets.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../..');
const PACKAGE_ROOT = path.join(REPO_ROOT, 'packages/lint');
const RULE_ID = '@typescript-eslint/naming-convention';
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
  "export const options = { baseUrl: '.', isError: true };",
  "export const baseUrl = '.';",
  '',
].join('\n');
const NAME_IN_MESSAGE = /name `([^`]+)`/;

const EXPECTED_NAMES = ['toJson', 'JsonValue', 'urlPattern', 'baseUrl'];
const NEVER_REPORTED = [
  'isOpen',
  'userId',
  'isError',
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
];

function entriesOf(tier: string): readonly FlatConfigEntry[] {
  for (const [name, entries] of Object.entries(configs)) {
    if (name === tier) return entries;
  }
  return [];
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

  it('[NCB-13][regression] the untyped tiers, both oxlint renders, the oxlint JSON presets and the repo .oxlintrc.json name no naming-convention entry', () => {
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

  it('[NCB-14] ESLint with the repo config reports exactly the function toJson, the types JsonValue and urlPattern and the variable baseUrl, and no key of an object literal or a type', () => {
    expect(reported).toStrictEqual(EXPECTED_NAMES);
  });

  it('[NCB-15] the same run reports none of the keys isOpen, userId and isError (properties of types and object literals are not checked) and none of closed, userID, toJSON, jsonSchema, isRedacted, messageId, ruleId, Content-Id, HTTPStatus, AIFailure and DEFAULT_ID (invalid: a boolean with a prefix is caught, the rest are valid)', () => {
    expect(reported.length).toBeGreaterThan(0);
    for (const name of NEVER_REPORTED) {
      expect(reported, name).not.toContain(name);
    }
  });
});
