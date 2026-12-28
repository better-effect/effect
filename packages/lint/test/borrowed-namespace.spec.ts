import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import type { PresetName } from '../src/catalogue/row-types.ts';
import { isRecord } from '../src/kit/ast.ts';
import { configs } from '../src/presets.ts';
import { borrowed } from '../src/presets/borrowed.ts';
import type { FlatConfigEntry, RuleEntry } from '../src/presets.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const NAMESPACE_ID = '@typescript-eslint/no-namespace';
const OXLINT_NAMESPACE_ID = 'typescript/no-namespace';
const CAUGHT_ERROR_ID = 'preserve-caught-error';
const LIMIT_IDS: readonly string[] = ['complexity', 'max-depth', 'max-lines-per-function'];
const TYPESCRIPT_FILES = ['**/*.ts'];
const WARNING = 1;
const FAILURE = 2;
const WITH_NAMESPACE = 'export namespace Geometry {\n  export const sides = 4;\n}\n';
const WITHOUT_NAMESPACE = 'export const sides = 4;\n';
const NAMESPACE_LEVELS: readonly (readonly [PresetName, string])[] = [
  ['recommended', 'warn'],
  ['strict', 'error'],
  ['recommended-type-checked', 'warn'],
  ['strict-type-checked', 'error'],
  ['adopt', 'warn'],
];
const STRICT_TIERS: readonly PresetName[] = ['strict', 'strict-type-checked'];
const ALL_TIERS: readonly PresetName[] = [
  'recommended',
  'strict',
  'recommended-type-checked',
  'strict-type-checked',
];

const isLinterConfig = (value: unknown): value is Linter.Config => isRecord(value);

function namespaceReports(
  name: 'recommended' | 'strict',
  code: string,
): readonly Linter.LintMessage[] {
  const host: Linter.Config = {
    files: TYPESCRIPT_FILES,
    languageOptions: { parser: tseslint.parser },
    plugins: { '@typescript-eslint': tseslint.plugin },
  };
  const all: readonly unknown[] = [host, ...configs[name]];
  const linter = new Linter({ configType: 'flat' });
  return linter
    .verify(code, all.filter(isLinterConfig), { filename: 'geometry.ts' })
    .filter((message) => message.ruleId === NAMESPACE_ID);
}

function flatRules(entries: readonly FlatConfigEntry[]): Readonly<Record<string, RuleEntry>> {
  return Object.fromEntries(entries.flatMap((entry) => Object.entries(entry.rules)));
}

function levelOf(entry: unknown): unknown {
  return Array.isArray(entry) ? entry[0] : entry;
}

function oxlintRules(name: string): Readonly<Record<string, unknown>> {
  const text = readFileSync(path.join(PACKAGE_ROOT, `presets/oxlint/${name}.json`), 'utf8');
  const parsed: unknown = JSON.parse(text);
  const found = isRecord(parsed) ? parsed['rules'] : undefined;
  expect(isRecord(found), name).toBe(true);
  return isRecord(found) ? found : {};
}

describe('borrowed no-namespace in the user presets', () => {
  it('[NS-01] ESLint reports a namespace once at warn under recommended', () => {
    const reports = namespaceReports('recommended', WITH_NAMESPACE);
    expect(reports).toHaveLength(1);
    expect(reports[0]?.severity).toBe(WARNING);
  });

  it('[NS-01] [regression] ESLint reports nothing under recommended for a file without a namespace', () => {
    expect(namespaceReports('recommended', WITHOUT_NAMESPACE)).toStrictEqual([]);
    expect(namespaceReports('strict', WITHOUT_NAMESPACE)).toStrictEqual([]);
  });

  it('[NS-02] ESLint reports the same namespace at error under strict', () => {
    const reports = namespaceReports('strict', WITH_NAMESPACE);
    expect(reports).toHaveLength(1);
    expect(reports[0]?.severity).toBe(FAILURE);
  });

  it('[NS-02] the tiers and adopt configure the rule at the level of the tier they build on', () => {
    for (const [name, level] of NAMESPACE_LEVELS) {
      const rules = flatRules(configs[name]);
      expect(levelOf(rules[NAMESPACE_ID]), name).toBe(level);
    }
  });

  it('[NS-03] [regression] migrate-from-effect holds no entry for the rule', () => {
    const entries = configs['migrate-from-effect'];
    expect(entries).not.toHaveLength(0);
    for (const entry of entries) {
      expect(Object.keys(entry.rules), entry.name).not.toContain(NAMESPACE_ID);
    }
  });

  it('[NS-04] the shipped recommended oxlint preset switches the rule on at warn', () => {
    expect(levelOf(oxlintRules('recommended')[OXLINT_NAMESPACE_ID])).toBe('warn');
  });

  it('[NS-04] [regression] the shipped migrate-from-effect oxlint preset leaves the rule out', () => {
    expect(Object.keys(oxlintRules('migrate-from-effect'))).not.toContain(OXLINT_NAMESPACE_ID);
  });

  it('[NS-05] [regression] preserve-caught-error stays at warn in both strict tiers', () => {
    for (const name of STRICT_TIERS) {
      expect(levelOf(flatRules(configs[name])[CAUGHT_ERROR_ID]), name).toBe('warn');
    }
  });

  it('[NS-05] [regression] every other borrowed rule keeps the level of its borrowed entry', () => {
    const entries = [...borrowed.recommended, ...borrowed.typed].filter(
      (rule) => rule.id !== NAMESPACE_ID && !LIMIT_IDS.includes(rule.id),
    );
    for (const name of ALL_TIERS) {
      const rules = flatRules(configs[name]);
      for (const rule of entries) {
        if (rules[rule.id] === undefined) continue;
        expect(levelOf(rules[rule.id]), `${rule.id} in ${name}`).toBe(rule.level);
      }
    }
  });
});
