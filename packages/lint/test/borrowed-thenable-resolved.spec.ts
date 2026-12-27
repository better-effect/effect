import { createRequire } from 'node:module';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import unicorn from 'eslint-plugin-unicorn';
import { rowOf } from '../src/catalogue.ts';
import { isRecord } from '../src/kit/ast.ts';
import { borrowed, configs, renderOxlintPreset } from '../src/presets.ts';
import type { FlatConfigEntry } from '../src/presets.ts';
import { PRESET_NAMES } from './support/preset-rows.ts';

const THENABLE = 'unicorn/no-thenable';
const RESOLVED = 'promise/no-multiple-resolved';
const RULE_IDS: readonly string[] = [THENABLE, RESOLVED];
const PLAIN_TIERS = ['recommended', 'strict', 'migrate-from-effect'] as const;
const load: (id: string) => object = createRequire(import.meta.url);
const promise = load('eslint-plugin-promise');
const PROBLEMS = [
  'export const result = { then() { return 1; } };',
  'export const twice = new Promise((resolve) => {',
  '  resolve(1);',
  '  resolve(2);',
  '});',
  '',
].join('\n');
const CLEAN = [
  'export const result = { next() { return 1; } };',
  'export const once = new Promise((resolve) => {',
  '  resolve(1);',
  '});',
  '',
].join('\n');

const isLinterConfig = (value: unknown): value is Linter.Config => isRecord(value);

function reported(
  host: readonly unknown[],
  entries: readonly FlatConfigEntry[],
  code: string,
): readonly string[] {
  const all: readonly unknown[] = [...host, ...entries];
  return new Linter({ configType: 'flat' })
    .verify(code, all.filter(isLinterConfig), { filename: 'a.js' })
    .map((message) => `${message.ruleId ?? message.message} ${String(message.severity)}`)
    .filter((line) => RULE_IDS.some((id) => line.startsWith(id)));
}

describe('borrowed no-thenable and no-multiple-resolved', () => {
  it('[TMR-01] the catalogue has a built borrowed ESLint row for each rule with its fix', () => {
    const rows = ['no-thenable', 'no-multiple-resolved'].map((id) => rowOf(id));
    for (const row of rows) {
      expect(row).toMatchObject({
        kind: 'borrowed',
        status: 'built',
        severity: 'error',
        needs: 'syntax',
        host: ['eslint'],
        presets: [...PLAIN_TIERS],
        docRow: 'lint-and-tooling-plan §4.3',
      });
    }
    expect(rows[0]?.messages['found']?.fix).toBe('Rename the `then` member');
    expect(rows[1]?.messages['found']?.fix).toBe('Write `return` right after the first call');
  });

  it('[TMR-02] every preset switches both rules on once, adopt at warn and the others at error', () => {
    for (const name of PRESET_NAMES) {
      const level = name === 'adopt' ? 'warn' : 'error';
      const both = { [THENABLE]: level, [RESOLVED]: level };
      const found = configs[name]
        .flatMap((entry) => Object.entries(entry.rules))
        .filter(([id]) => RULE_IDS.includes(id));
      expect(Object.fromEntries(found), name).toStrictEqual(both);
      expect(found, name).toHaveLength(2);
    }
  });

  it('[TMR-03] the entry that names the rules registers both plugins, and no other entry does', () => {
    for (const name of PRESET_NAMES) {
      expect(
        configs[name].filter((entry) => THENABLE in entry.rules),
        name,
      ).toHaveLength(1);
      for (const entry of configs[name]) {
        const named = THENABLE in entry.rules;
        expect(Object.keys(entry.plugins), entry.name).toStrictEqual(
          named ? ['@better-effect', 'promise', 'unicorn'] : ['@better-effect'],
        );
        expect(entry.plugins['unicorn'], entry.name).toBe(named ? unicorn : undefined);
        expect(entry.plugins['promise'], entry.name).toBe(named ? promise : undefined);
      }
    }
  });

  it('[TMR-04] ESLint reports both problems with the preset alone and nothing on clean code', () => {
    for (const name of PLAIN_TIERS) {
      expect(reported([], configs[name], PROBLEMS), name).toStrictEqual([
        `${THENABLE} 2`,
        `${RESOLVED} 2`,
      ]);
      expect(reported([], configs[name], CLEAN), name).toStrictEqual([]);
    }
  });

  it('[TMR-05] adopt reports both problems as warnings', () => {
    expect(reported([], configs.adopt, PROBLEMS)).toStrictEqual([`${THENABLE} 1`, `${RESOLVED} 1`]);
  });

  it('[TMR-06] a project that registers the same plugin objects gets both reports', () => {
    const same = { plugins: { promise, unicorn } };
    expect(reported([same], configs.strict, PROBLEMS)).toHaveLength(2);
  });

  it('[TMR-07] exceptional: ESLint names the plugin when a project registers another copy of it', () => {
    for (const name of ['unicorn', 'promise']) {
      const other = { plugins: { [name]: { rules: {} } } };
      expect(() => reported([other], configs.strict, PROBLEMS)).toThrow(
        `Cannot redefine plugin "${name}"`,
      );
    }
  });

  it('[TMR-08][regression] no oxlint preset names either rule', () => {
    for (const name of ['recommended', 'migrate-from-effect'] as const) {
      const text = renderOxlintPreset(name);
      for (const id of ['no-thenable', 'no-multiple-resolved']) expect(text).not.toContain(id);
    }
  });

  it('[TMR-09] borrowed.recommended holds the promise rule once, at error, with a note', () => {
    const found = borrowed.recommended.filter((rule) => rule.id === RESOLVED);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ level: 'error', options: [] });
    expect(found[0]?.note).toContain('return right after the first call');
  });
});
